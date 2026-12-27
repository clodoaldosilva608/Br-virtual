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
import {
  mergeGeometries, mergeVertices,
} from "three/addons/utils/BufferGeometryUtils.js";
import { buildCockpit, type Avatar, type Car } from "./gameplay";

const smooth = (a: number, b: number, v: number): number => {
  const t = THREE.MathUtils.clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Suaviza as normais da malha GLB sem quebrar UV/rig: remove a normal
 * original (senão o mergeVertices não funde vértices que só diferem
 * nela), funde por posição+UV (costuras de UV continuam separadas) e
 * recalcula as normais pela média das faces vizinhas.
 */
function smoothNormals(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  geometry.deleteAttribute("normal");
  const merged = mergeVertices(geometry, 1e-4);
  merged.computeVertexNormals();
  return merged;
}

/**
 * Refino 12 (partes separadas): peças estáticas do mesmo
 * material fundidas num mesh só — detalhe novo sem explodir
 * draw calls. `placed` posiciona a geometria antes da fusão;
 * `profileGeo` extruda um perfil lateral (z,y) na largura x,
 * como os painéis do carro.
 */
function placed(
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

function fused(
  geos: THREE.BufferGeometry[], material: THREE.Material,
): THREE.Mesh {
  // ExtrudeGeometry é não-indexada e primitivas são indexadas:
  // sem normalizar, mergeGeometries retorna null.
  const normalized = geos.some((g) => !g.index)
    ? geos.map((g) => (g.index ? g.toNonIndexed() : g))
    : geos;
  const mesh = new THREE.Mesh(mergeGeometries(normalized, false)!, material);
  mesh.castShadow = true;
  return mesh;
}

function profileGeo(
  points: [number, number][], width: number, bevel = 0.008,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  points.forEach(([z, y], i) => {
    if (i === 0) shape.moveTo(z, y);
    else shape.lineTo(z, y);
  });
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: width, bevelEnabled: true,
    bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, steps: 1,
  });
  geometry.rotateY(-Math.PI / 2); // shape x -> mundo z, depth -> -x
  geometry.translate(width / 2, 0, 0);
  return geometry;
}

/**
 * Sombra de contato sob avatar/carro (Refino 8): núcleo escuro
 * sob o corpo (retângulo arredondado no carro, elipse nos pés do
 * avatar) + halo radial suave. Antes era só o gradiente radial
 * largo e fraco: no A56 o carro flutuava e, ao escurecer, virava
 * mancha oval maior que o carro. Agora o núcleo ancora as rodas/
 * pés e a borda some em ~0,25 m. 2 tris, 1 draw, textura 256².
 */
function blobShadow(
  width: number, depth: number, opacity: number,
  shape: "car" | "avatar" = "car",
): THREE.Mesh {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  const halo = ctx.createRadialGradient(128, 128, 10, 128, 128, 126);
  halo.addColorStop(0, "rgba(8,10,12,0.30)");
  halo.addColorStop(0.68, "rgba(8,10,12,0.16)");
  halo.addColorStop(1, "rgba(8,10,12,0)");
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, 256, 256);
  ctx.save();
  ctx.shadowColor = "rgba(8,10,12,0.55)";
  ctx.shadowBlur = shape === "car" ? 26 : 20;
  ctx.fillStyle = "rgba(8,10,12,0.46)";
  ctx.beginPath();
  if (shape === "car") {
    // Núcleo sob a carroceria: inset que acompanha o retângulo
    // do carro sem vazar para além dos para-choques.
    if (typeof ctx.roundRect === "function") {
      ctx.roundRect(34, 26, 188, 204, 42);
    } else {
      ctx.ellipse(128, 128, 94, 102, 0, 0, Math.PI * 2);
    }
  } else {
    ctx.ellipse(128, 128, 62, 74, 0, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.fill(); // segunda passada reforça o núcleo, não a borda
  ctx.restore();
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, depth),
    new THREE.MeshBasicMaterial({
      map: texture, transparent: true, opacity,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    }),
  );
  mesh.name = "contact-shadow";
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.03;
  mesh.renderOrder = 2;
  return mesh;
}

/** Gerador pseudoaleatório determinístico (cabelo/barba estáveis). */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/**
 * Cabelo cacheado curto com degradê e barba desenhada da referência,
 * em instâncias pequenas presas ao osso da cabeça (não deformam a
 * animação). Medidas da malha escalada (0..1,75 m): crânio x±0,084,
 * frente z≈0,10/nuca z≈-0,108, topo y=1,75, olhos y≈1,625, boca
 * y≈1,56, queixo y≈1,50; osso head em y=1,50. O elipsoide dos
 * cachos fica rente ao crânio (volume só no topo, como na
 * referência); degradê: cachos menores e ralos perto da linha.
 */
function addHairAndBeard(rig: Rig): void {
  const random = seeded(20261222);
  const hairMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.62, envMapIntensity: 0.42,
  });
  const curlGeo = new THREE.IcosahedronGeometry(1, 1);
  const center = new THREE.Vector3(0, 0.145, -0.005); // rel. ao osso head
  const radii = new THREE.Vector3(0.081, 0.098, 0.099);

  const curls: { pos: THREE.Vector3; scale: number }[] = [];
  for (let i = 0; i < 9000 && curls.length < 720; i++) {
    // Direção sobre o elipsoide do crânio (viés para o topo).
    const azimuth = random() * Math.PI * 2;
    const up = 1 - Math.pow(random(), 0.72) * 1.58; // 1 = topo, -0,58 = nuca
    const ring = Math.sqrt(Math.max(0, 1 - up * up));
    const dir = new THREE.Vector3(
      Math.cos(azimuth) * ring, up, Math.sin(azimuth) * ring,
    );
    const pos = new THREE.Vector3(
      center.x + dir.x * radii.x,
      center.y + dir.y * radii.y,
      center.z + dir.z * radii.z,
    );
    const worldY = pos.y + 1.50;
    // Linha do cabelo: testa livre abaixo de ~1,69, laterais com
    // degradê até ~1,65 (acima da orelha) e nuca até ~1,61.
    const facing = THREE.MathUtils.clamp(dir.z, -1, 1);
    const hairline = 1.65 + (facing > 0 ? facing * 0.04 : facing * 0.056);
    if (worldY < hairline) continue;
    // Degradê: perto da linha, cachos menores e mais ralos; o volume
    // fica concentrado no topo (dir.y alto).
    const fade = THREE.MathUtils.clamp((worldY - hairline) / 0.07, 0, 1);
    if (random() > 0.18 + fade * 0.82) continue;
    const topness = THREE.MathUtils.clamp(dir.y, 0, 1);
    const scale = (0.0058 + random() * 0.0048)
      * (0.45 + fade * 0.55) * (0.75 + topness * 0.45);
    // Empurra só um pouco para fora: cacho rente, sem efeito afro.
    pos.addScaledVector(dir, scale * 0.18);
    curls.push({ pos, scale });
  }
  const hair = new THREE.InstancedMesh(curlGeo, hairMat, curls.length);
  const dummy = new THREE.Object3D();
  const curlColor = new THREE.Color();
  curls.forEach(({ pos, scale }, i) => {
    dummy.position.copy(pos);
    dummy.rotation.set(random() * 3, random() * 3, random() * 3);
    dummy.scale.set(scale, scale * (0.7 + random() * 0.35), scale);
    dummy.updateMatrix();
    hair.setMatrixAt(i, dummy.matrix);
    // Variação de tom fio a fio (preto quente a castanho), sem
    // massa chapada de uma cor só sob o sol.
    curlColor.setHex(0x241c16).offsetHSL(0, 0, (random() - 0.35) * 0.07);
    hair.setColorAt(i, curlColor);
  });
  hair.castShadow = true;
  rig.bones.head.add(hair);

  // Barba curta sobre o maxilar: linha da bochecha y≈1,575 na
  // frente descendo às laterais, queixo y≈1,505, boca (y≈1,56)
  // livre. Coordenadas rel. ao osso head (y=1,50); elipse rente à
  // malha (maxilar x±0,077, frente z≈0,105).
  const beard: { pos: THREE.Vector3; scale: number }[] = [];
  for (let i = 0; i < 2600 && beard.length < 260; i++) {
    const angle = (random() - 0.5) * 2.6; // 0 = frente (+z), ±1,3 = laterais
    const t = random(); // 0 = linha da bochecha, 1 = queixo
    const cheekY = 0.051 + Math.abs(angle) * 0.015;
    const y = cheekY - t * (0.046 + Math.abs(angle) * 0.010);
    const shrink = 1 - t * 0.13;
    const pos = new THREE.Vector3(
      Math.sin(angle) * 0.074 * shrink,
      y,
      Math.cos(angle) * 0.095 * shrink + 0.003,
    );
    // Boca livre: frente, altura dos lábios (y rel. 0,045..0,068).
    if (Math.abs(angle) < 0.62 && y > 0.050 && y < 0.070) continue;
    // Degradê na borda superior: ralo perto da linha da bochecha.
    if (t < 0.22 && random() > 0.35 + t * 3) continue;
    beard.push({ pos, scale: 0.0034 + random() * 0.0024 });
  }
  // Bigode fino sobre o lábio superior (y≈1,572).
  for (let i = 0; i < 22; i++) {
    const angle = (random() - 0.5) * 0.8;
    beard.push({
      pos: new THREE.Vector3(
        Math.sin(angle) * 0.072, 0.066 + random() * 0.004,
        Math.cos(angle) * 0.094 + 0.003,
      ),
      scale: 0.0032 + random() * 0.0018,
    });
  }
  const beardMat = new THREE.MeshStandardMaterial({
    color: 0x33261d, roughness: 0.9, transparent: true, opacity: 0.92,
  });
  const beardMesh = new THREE.InstancedMesh(curlGeo, beardMat, beard.length);
  beard.forEach(({ pos, scale }, i) => {
    dummy.position.copy(pos);
    dummy.rotation.set(random() * 3, random() * 3, random() * 3);
    dummy.scale.set(scale, scale * 0.8, scale * 0.38);
    dummy.updateMatrix();
    beardMesh.setMatrixAt(i, dummy.matrix);
  });
  rig.bones.head.add(beardMesh);

  // Olhos e sobrancelhas: a textura do GLB borra o olhar de
  // perto; íris escura com brilho e sobrancelha desenhada por
  // cima, presos ao head (olhos y≈1,625 rel. 0,125; frente z≈0,10).
  const irisMat = new THREE.MeshPhysicalMaterial({
    color: 0x1c130c, roughness: 0.12, clearcoat: 1,
    envMapIntensity: 1.4,
  });
  const browMat = new THREE.MeshStandardMaterial({
    color: 0x241c16, roughness: 0.85,
  });
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0115, 14, 10), irisMat);
    eye.scale.set(1.25, 0.82, 0.55);
    eye.position.set(side * 0.031, 0.125, 0.096);
    rig.bones.head.add(eye);
    const brow = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.0035, 0.026, 2, 6), browMat,
    );
    brow.rotation.z = Math.PI / 2 - side * 0.14;
    brow.rotation.y = side * 0.25;
    brow.position.set(side * 0.032, 0.148, 0.094);
    rig.bones.head.add(brow);
  }

  // Brinco pequeno na orelha esquerda (conceito).
  const earring = new THREE.Mesh(
    new THREE.TorusGeometry(0.006, 0.0016, 6, 16),
    new THREE.MeshStandardMaterial({
      color: 0xd7dde3, roughness: 0.18, metalness: 0.95, envMapIntensity: 2.8,
    }),
  );
  earring.position.set(0.088, 0.088, -0.004);
  rig.bones.head.add(earring);

  // Orelhas (a malha base quase não as tem): achatadas, tom de pele.
  const skin = new THREE.MeshStandardMaterial({ color: 0x8a5638, roughness: 0.58, envMapIntensity: 0.45 });
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), skin);
    ear.scale.set(0.011, 0.027, 0.020);
    ear.position.set(side * 0.086, 0.107, -0.006);
    ear.rotation.z = side * 0.12;
    rig.bones.head.add(ear);
  }
}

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
  // Pesos contínuos por máscaras aditivas suaves (sem ramos
  // exclusivos por x/y, que rasgavam a lateral da perna/pé: a
  // coxa externa |x|≈0,185 e o pé |x|≈0,20 caíam no ramo do
  // braço). Cada máscara satura em 1 sobre a superfície do
  // membro (distância à linha central do osso) e só transiciona
  // nas articulações/tronco; a partição cabeça -> braços ->
  // pernas -> tronco soma 1 em todo vértice. Simulação sobre a
  // malha real (script em /tmp, réplica destas fórmulas):
  // stretch máximo de aresta na marcha 74,8x -> 3,6x.
  const armLine: [number, number, number][] = [
    [0.20, 1.44, -0.07], [0.225, 1.30, -0.07], [0.245, 1.17, -0.075],
    [0.26, 1.05, -0.065], [0.285, 0.94, -0.04], [0.28, 0.80, -0.03],
    [0.27, 0.725, -0.028],
  ];
  const legLine: [number, number, number][] = [
    [0.10, 0.94, -0.015], [0.105, 0.49, -0.025], [0.11, 0.10, -0.03],
    [0.11, 0.03, -0.10], [0.125, 0.035, 0.16],
  ];
  const lineDistance = (
    x: number, y: number, z: number,
    line: [number, number, number][], side: number,
  ): number => {
    let best = Infinity;
    for (let s = 0; s < line.length - 1; s++) {
      const [ax, ay, az] = line[s];
      const [bx, by, bz] = line[s + 1];
      const abx = side * (bx - ax), aby = by - ay, abz = bz - az;
      const t = THREE.MathUtils.clamp(
        ((x - side * ax) * abx + (y - ay) * aby + (z - az) * abz)
          / (abx * abx + aby * aby + abz * abz),
        0, 1,
      );
      const dx = x - (side * ax + abx * t);
      const dy = y - (ay + aby * t);
      const dz = z - (az + abz * t);
      best = Math.min(best, Math.hypot(dx, dy, dz));
    }
    return best;
  };
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const weights = new Map<string, number>();
    const add = (name: string, w: number) => {
      if (w > 0.001) weights.set(name, (weights.get(name) ?? 0) + w);
    };
    // Cabeça: blend smooth(1,40, 1,50) — o queixo (y≈1,50) fica
    // 100% no osso head, então a barba presa nele não escorrega
    // sobre a malha; a elipse horizontal exclui ombros/trapézio.
    const ellipse = Math.hypot(x / 0.105, (z + 0.005) / 0.135);
    const head = smooth(1.40, 1.50, y) * (1 - smooth(1.0, 1.75, ellipse));
    add("head", head);
    let rest = 1 - head;
    // Braços: distância à linha ombro->dedos + portão lateral.
    // Abaixo de y=0,85 o portão exige |x|>0,20 (a mão vive em
    // |x|≥0,24; a coxa externa, em |x|≤0,20, fica fora) e o
    // peso é exatamente zero abaixo de y=0,68 (pontas dos dedos
    // em y≈0,724 já saturam).
    const armMask = [1, -1].map((side) => {
      const low = 1 - smooth(0.85, 1.05, y);
      const handGate = (1 - low) + low * smooth(0.20, 0.24, side * x);
      return (1 - smooth(0.075, 0.12, lineDistance(x, y, z, armLine, side)))
        * smooth(0.12, 0.24, side * x)
        * smooth(0.68, 0.72, y)
        * handGate;
    });
    const armTotal = Math.min(1, armMask[0] + armMask[1]);
    const elbow = smooth(1.26, 1.08, y); // 0 acima, 1 abaixo do cotovelo
    ["L", "R"].forEach((side, s) => {
      const share = armMask[s] / Math.max(armMask[0] + armMask[1], 1e-9);
      add(`upperArm${side}`, rest * armTotal * share * (1 - elbow));
      add(`forearm${side}`, rest * armTotal * share * elbow);
    });
    rest *= 1 - armTotal;
    // Pernas: distância à linha quadril->joelho->tornozelo->
    // calcanhar->dedos (pé inteiro 100% shin); o portão de lado
    // largo (±0,06) mistura L/R no cavalo sem degrau em x=0.
    const legMask = [1, -1].map((side) => (
      (1 - smooth(0.095, 0.16, lineDistance(x, y, z, legLine, side)))
      * (1 - smooth(0.98, 1.06, y))
      * smooth(-0.06, 0.06, side * x)
    ));
    const legTotal = Math.min(1, legMask[0] + legMask[1]);
    const knee = smooth(0.60, 0.42, y); // 0 acima, 1 abaixo do joelho
    ["L", "R"].forEach((side, s) => {
      const share = legMask[s] / Math.max(legMask[0] + legMask[1], 1e-9);
      add(`thigh${side}`, rest * legTotal * share * (1 - knee));
      add(`shin${side}`, rest * legTotal * share * knee);
    });
    rest *= 1 - legTotal;
    // Tronco restante: quadril embaixo, coluna em cima.
    const spine = smooth(0.98, 1.20, y);
    add("spine", rest * spine);
    add("hips", rest * (1 - spine));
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

/**
 * Acessórios da referência: cordão fino em V sobre o peito com cruz,
 * relógio justo no pulso esquerdo e pulseira dupla no direito.
 * Medidas da malha: peito z≈0,09 em y=1,32 e z≈0,05 em y=1,42,
 * pescoço x±0,07 em y≈1,48; pulsos centrados em (±0,285; 0,94;
 * -0,04) com raio ≈0,035. Osso spine em y=1,16, forearm em
 * (±0,27; 1,17). Conferido contra os pesos novos: peito na
 * altura do cordão/cruz é 100% spine e mão/pulso é 100%
 * forearm, então os acessórios acompanham a malha sem
 * escorregar (cabelo/barba/orelhas idem no head, queixo 100%).
 */
function addAccessories(rig: Rig): void {
  const silver = new THREE.MeshStandardMaterial({
    color: 0xd7dde3, roughness: 0.18, metalness: 0.95, envMapIntensity: 1.35,
  });
  // Cordão: tubo fino descendo do pescoço em V rente à camiseta
  // até a cruz no esterno (y≈1,33), fechando atrás do pescoço.
  const chainPoints = [
    [0, 0.325, -0.062], [0.052, 0.318, -0.038], [0.066, 0.305, 0.012],
    [0.052, 0.272, 0.052], [0.034, 0.228, 0.074], [0.014, 0.198, 0.086],
    [0, 0.188, 0.090],
    [-0.014, 0.198, 0.086], [-0.034, 0.228, 0.074], [-0.052, 0.272, 0.052],
    [-0.066, 0.305, 0.012], [-0.052, 0.318, -0.038],
  ].map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const chain = new THREE.Mesh(
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(chainPoints, true), 72, 0.0028, 6, true,
    ),
    silver,
  );
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.046, 0.005), silver);
  crossV.position.set(0, 0.158, 0.094);
  crossV.rotation.x = -0.10;
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.029, 0.009, 0.005), silver);
  crossH.position.set(0, 0.170, 0.095);
  crossH.rotation.x = -0.10;
  rig.bones.spine.add(chain, crossV, crossH);

  const black = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.45 });
  // Relógio: pulseira justa ao redor do pulso + caixa na face externa.
  const watch = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.0095, 8, 24), black);
  watch.position.set(0.015, -0.225, -0.040);
  watch.rotation.set(Math.PI / 2 - 0.10, 0, -0.06);
  watch.scale.set(1, 1, 1.25); // faixa mais larga ao longo do braço
  const watchFace = new THREE.Mesh(
    new THREE.CylinderGeometry(0.021, 0.021, 0.013, 16), black,
  );
  watchFace.position.set(0.047, -0.225, -0.040);
  watchFace.rotation.z = Math.PI / 2;
  const watchGlass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016, 0.016, 0.004, 16),
    new THREE.MeshStandardMaterial({
      color: 0x2c3e4a, roughness: 0.15, metalness: 0.4,
    }),
  );
  watchGlass.position.set(0.054, -0.225, -0.040);
  watchGlass.rotation.z = Math.PI / 2;
  rig.bones.forearmL.add(watch, watchFace, watchGlass);
  // Anel prateado no dedo da mão esquerda (conceito): aro fino
  // logo abaixo do pulso, acompanhando o forearm como o relógio.
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0115, 0.0028, 8, 20), silver);
  ring.position.set(0.038, -0.335, -0.038);
  ring.rotation.set(Math.PI / 2 - 0.12, 0, -0.08);
  rig.bones.forearmL.add(ring);
  // Pulseira: dois cordões finos justos no pulso direito.
  for (const dy of [-0.008, 0.008]) {
    const bracelet = new THREE.Mesh(
      new THREE.TorusGeometry(0.0345, 0.0048, 8, 24), black,
    );
    bracelet.position.set(-0.015, -0.232 + dy, -0.040);
    bracelet.rotation.set(Math.PI / 2 + 0.08, 0, 0.06);
    rig.bones.forearmR.add(bracelet);
  }
}

/**
 * Refino 12 — avatar por partes sobre a malha única do GLB.
 * Tênis, barra dobrada do jeans, barra da manga e punho como
 * peças separadas presas aos ossos (shin/upperArm/forearm/
 * spine), fundidas por material: 18 meshes, ~6,7 mil tris.
 * Medidas da malha escalada (ver buildRig): pé z -0,10..0,16
 * com sola em y=0, tornozelo (±0,11; 0,10; -0,03), osso shin
 * em (±0,11; 0,49), manga termina ~y=1,30 sobre a linha do
 * braço (±0,225; 1,30; -0,07), pulso (±0,285; 0,94; -0,04).
 * A sola nova termina exatamente em y=0 (lugs rentes,
 * toe-spring forte e calcanhar arredondado): solePlantY
 * continua plantando o pé de apoio sem flutuar nem afundar —
 * simulado contra os pontos calcanhar/meio/dedos da fórmula
 * em todo o ciclo (pior desvio -3 mm correndo, dentro da
 * tolerância de -8/+9 mm que a malha original já tinha).
 * Limite do GLB declarado: sem osso de dedos/mão, dedo
 * sobreposto duplicaria a mão da malha ao balançar; o punho
 * ganha transição (taper de pele) e a manga, barra com
 * costura. Acessórios existentes intactos.
 */
function addAvatarParts(rig: Rig): void {
  const rubber = new THREE.MeshStandardMaterial({
    color: 0xf0eee9, roughness: 0.55, envMapIntensity: 0.5,
  });
  const upperMat = new THREE.MeshStandardMaterial({
    color: 0xf5f2ec, roughness: 0.86, envMapIntensity: 0.4,
  });
  const greyMat = new THREE.MeshStandardMaterial({
    color: 0xd8d3c8, roughness: 0.8, envMapIntensity: 0.4,
  });
  const cuffMat = new THREE.MeshStandardMaterial({
    color: 0x7d9cbd, roughness: 0.95, side: THREE.DoubleSide,
  });
  const stitchMat = new THREE.MeshStandardMaterial({
    color: 0xc9a876, roughness: 0.85,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0x8a5638, roughness: 0.58, envMapIntensity: 0.45,
  });
  const box = (w: number, h: number, d: number) =>
    new THREE.BoxGeometry(w, h, d);

  for (const side of [1, -1]) {
    const shin = side > 0 ? rig.bones.shinL : rig.bones.shinR;
    // Coordenadas locais do shin: y local = y mundo - 0,49.
    // Sola com relevo: perfil com toe-spring + lugs rentes ao
    // plano y=0 (relevo visível de lado/atrás, sem afundar).
    const soleGeos: THREE.BufferGeometry[] = [
      profileGeo([
        [-0.112, -0.462], [-0.104, -0.455], [0.140, -0.455],
        [0.170, -0.458], [0.178, -0.468], [0.148, -0.474],
        [0.105, -0.483], [-0.088, -0.483], [-0.110, -0.476],
      ], 0.082, 0.007),
    ];
    for (let i = 0; i < 8; i++) {
      const z = -0.082 + i * 0.025;
      for (const lx of [-0.025, 0.025]) {
        soleGeos.push(placed(box(0.038, 0.009, 0.015), lx, -0.4855, z));
      }
    }
    // Cabedal: perfil do tênis de cano baixo sobre o pé da
    // malha (calcanhar alto, gola no tornozelo, vamp até a
    // biqueira); o pé original fica dentro, sem vazar.
    const upperGeos: THREE.BufferGeometry[] = [
      profileGeo([
        [-0.104, -0.462], [-0.100, -0.398], [-0.056, -0.382],
        [-0.010, -0.392], [0.030, -0.390], [0.080, -0.410],
        [0.130, -0.434], [0.166, -0.452], [0.174, -0.462],
      ], 0.070, 0.010),
    ];
    // Detalhes cinza fundidos: entressola, biqueira, contraforte
    // do calcanhar, língua, cadarço genérico (5 travessas
    // alternadas + ilhós) e costura lateral — sem marca.
    const greyGeos: THREE.BufferGeometry[] = [
      profileGeo([
        [-0.110, -0.450], [0.168, -0.450], [0.180, -0.458],
        [-0.108, -0.458],
      ], 0.086, 0.006),
      profileGeo([ // biqueira sobre o vamp
        [0.082, -0.456], [0.092, -0.416], [0.138, -0.436],
        [0.170, -0.456],
      ], 0.074, 0.009),
      profileGeo([ // contraforte
        [-0.107, -0.456], [-0.103, -0.398], [-0.072, -0.392],
        [-0.064, -0.456],
      ], 0.074, 0.009),
      placed(box(0.052, 0.010, 0.090), 0, -0.394, 0.048, 0.42), // língua
    ];
    const laceY = [-0.382, -0.383, -0.393, -0.401, -0.410];
    laceY.forEach((y, i) => {
      greyGeos.push(placed(
        box(0.058, 0.007, 0.013), 0, y, 0.012 + i * 0.020,
        0.42, i % 2 === 0 ? 0.16 : -0.16,
      ));
    });
    for (const lx of [-0.033, 0.033]) { // faixa dos ilhós
      greyGeos.push(placed(box(0.012, 0.006, 0.105), lx, -0.398, 0.052, 0.42));
    }
    for (const lx of [-0.0465, 0.0465]) { // costura cabedal/sola
      greyGeos.push(placed(box(0.003, 0.004, 0.230), lx, -0.446, 0.030));
    }
    for (const [geos, material] of [
      [soleGeos, rubber], [upperGeos, upperMat], [greyGeos, greyMat],
    ] as const) {
      const part = fused(geos, material);
      part.position.x = side * 0.008; // pé levemente para fora do eixo
      shin.add(part);
    }
    // Barra dobrada do jeans: anel claro (avesso) no tornozelo
    // com borda enrolada e costura dupla aparente.
    const cuff = fused([
      placed(
        new THREE.CylinderGeometry(0.057, 0.059, 0.055, 18, 1, true),
        0, -0.345, -0.028,
      ),
      placed(
        new THREE.TorusGeometry(0.058, 0.0045, 6, 18),
        0, -0.371, -0.028, Math.PI / 2,
      ),
    ], cuffMat);
    const cuffStitch = fused([
      placed(
        new THREE.TorusGeometry(0.0585, 0.0018, 5, 18),
        0, -0.322, -0.028, Math.PI / 2,
      ),
      placed(
        new THREE.TorusGeometry(0.0595, 0.0018, 5, 18),
        0, -0.364, -0.028, Math.PI / 2,
      ),
    ], stitchMat);
    shin.add(cuff, cuffStitch);

    // Barra da manga com costura sobre o fim da manga da malha
    // (local do upperArm: centro da manga rel. ao osso).
    const upperArm = side > 0 ? rig.bones.upperArmL : rig.bones.upperArmR;
    // Refino 41: barra da manga rente (faixa cilíndrica), sem o
    // torus branco saliente que lia como anel no cotovelo.
    const hem = fused([
      placed(
        new THREE.CylinderGeometry(0.058, 0.056, 0.045, 16, 1, true),
        side * 0.015, -0.145, -0.070, 0, 0, side * 0.16,
      ),
    ], upperMat);
    const hemStitch = fused([
      placed(
        new THREE.CylinderGeometry(0.057, 0.057, 0.004, 16, 1, true),
        side * 0.017, -0.163, -0.070, 0, 0, side * 0.16,
      ),
    ], stitchMat);
    upperArm.add(hem, hemStitch);
    // Punho: transição afunilada de pele entre antebraço e mão
    // (relógio/pulseira continuam logo acima, sem tocar).
    const forearm = side > 0 ? rig.bones.forearmL : rig.bones.forearmR;
    const wrist = fused([
      placed(
        new THREE.CylinderGeometry(0.033, 0.029, 0.055, 12),
        side * 0.016, -0.250, -0.040, 0, 0, side * 0.06,
      ),
    ], skinMat);
    forearm.add(wrist);
  }

  // Barra da camiseta com costura: tubo elíptico no quadril
  // (local do spine, y mundo ~1,015), rente ao tronco.
  const ellipseTube = (
    rx: number, rz: number, tube: number, y: number,
  ): THREE.BufferGeometry => {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      points.push(new THREE.Vector3(Math.cos(a) * rx, y, Math.sin(a) * rz - 0.005));
    }
    return new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(points, true), 40, tube, 6, true,
    );
  };
  rig.bones.spine.add(
    fused([ellipseTube(0.178, 0.118, 0.012, -0.145)], upperMat),
    fused([ellipseTube(0.186, 0.126, 0.0018, -0.130)], stitchMat),
  );
}

/**
 * Altura da sola mais baixa (calcanhar/meio/dedos) de uma perna
 * com ângulos de coxa/canela dados, em forma fechada. O offset
 * do mesh é o negativo do mínimo das duas pernas: o pé de apoio
 * planta no solo (antes o bob |cos| só levantava o corpo e a
 * perna de balanço arrastava, pois o joelho dobrava na fase de
 * apoio). Simulação na malha real: sola de apoio entre -0,8 e
 * +0,9 cm ao longo do ciclo, com folga de balanço de ~4 cm
 * andando e ~15 cm correndo.
 */
function solePlantY(
  thighL: number, shinL: number, thighR: number, shinR: number,
): number {
  const leg = (thigh: number, shin: number): number => {
    const kneeY = 0.94 - 0.45 * Math.cos(thigh);
    const total = thigh + shin;
    let lowest = Infinity;
    for (const [py, pz] of [[0, -0.11], [0, 0.02], [0.005, 0.16]] as const) {
      lowest = Math.min(
        lowest, kneeY + (py - 0.49) * Math.cos(total) - pz * Math.sin(total),
      );
    }
    return lowest;
  };
  return THREE.MathUtils.clamp(
    -Math.min(leg(thighL, shinL), leg(thighR, shinR)), -0.14, 0.02,
  );
}

/**
 * Pose procedural: marcha com joelho dobrando no balanço (pico
 * no meio do balanço, perna de apoio esticada), quadril com
 * giro/balanço e coluna em contrarrotação, sola plantada via
 * solePlantY. `air` (0..1) mistura para a pose aérea simétrica
 * (joelhos dobrados, braços à frente) sem assimetria L/R.
 */
function animateRig(rig: Rig, phase: number, amp: number, air: number): void {
  const b = rig.bones;
  const swing = Math.sin(phase) * amp;
  const bendL = Math.pow(Math.max(0, Math.sin(phase - 1.1)), 1.2) * amp * 1.25;
  const bendR = Math.pow(Math.max(0, -Math.sin(phase - 1.1)), 1.2) * amp * 1.25;
  const mix = (gait: number, airPose: number) =>
    THREE.MathUtils.lerp(gait, airPose, air);
  // Refino 17 (avatar rígido): a pose era seno puro em fase em
  // todas as juntas — robô. Movimento secundário defasado:
  // quadril desloca lateral sobre o pé de apoio, ombros rolam
  // em contrarrotação com atraso, antebraço atrasa em relação
  // ao braço, cabeça estabiliza contra o balanço do tronco e
  // os braços abrem/fecham levemente (z) fora de fase. Sola
  // continua plantada por solePlantY (offset vertical igual).
  const lag = Math.sin(phase - 0.55) * amp;
  const lag2 = Math.sin(phase - 1.05) * amp;
  b.hips.rotation.set(
    mix(Math.sin(phase * 2) * amp * 0.03, 0),
    mix(Math.sin(phase) * amp * 0.16, 0),
    mix(Math.cos(phase) * amp * 0.085, 0),
  );
  b.hips.position.x = mix(Math.cos(phase) * amp * 0.045, 0);
  b.thighL.rotation.x = mix(swing, -0.18);
  b.thighR.rotation.x = mix(-swing, -0.18);
  b.thighL.rotation.z = mix(Math.cos(phase) * amp * 0.05, 0.03);
  b.thighR.rotation.z = mix(Math.cos(phase) * amp * 0.05, -0.03);
  b.shinL.rotation.x = mix(bendL, 0.65);
  b.shinR.rotation.x = mix(bendR, 0.65);
  b.upperArmL.rotation.x = mix(-lag * 0.72, -0.85);
  b.upperArmR.rotation.x = mix(lag * 0.72, -0.85);
  b.upperArmL.rotation.z = mix(0.045 + Math.cos(phase - 0.4) * amp * 0.07, 0.18);
  b.upperArmR.rotation.z = mix(-0.045 - Math.cos(phase - 0.4) * amp * 0.07, -0.18);
  b.forearmL.rotation.x = mix(-0.22 - Math.max(0, lag2) * 0.55, -0.35);
  b.forearmR.rotation.x = mix(-0.22 - Math.max(0, -lag2) * 0.55, -0.35);
  b.spine.rotation.set(
    mix(amp * 0.14 + Math.sin(phase * 2 - 0.5) * amp * 0.035, 0.16),
    mix(-lag * 0.13, 0),
    mix(-Math.cos(phase - 0.35) * amp * 0.055, 0),
  );
  // Cabeça estabilizada: contrarrola o tronco e atrasa o giro.
  b.head.rotation.set(
    mix(-amp * 0.09, -0.08),
    mix(lag2 * 0.05, 0),
    mix(Math.cos(phase - 0.35) * amp * 0.04, 0),
  );
  // Planta a sola no chão; no ar o offset some (o grupo sobe).
  rig.mesh.position.y = solePlantY(swing, bendL, -swing, bendR) * (1 - air);
}

async function loadFirstMesh(url: string): Promise<THREE.Mesh> {
  // Os GLB viajam em base64 (.b64) porque o push do repositório só
  // aceita UTF-8; decodifica e entrega o binário ao GLTFLoader.
  const response = await fetch(`${url}.b64`);
  if (!response.ok) {
    throw new Error(`GLB ${url}: HTTP ${response.status} ao baixar ${url}.b64`);
  }
  const text = await response.text();
  if (text.trim().length < 100) {
    throw new Error(`GLB ${url}: arquivo vazio ou truncado (${text.length} chars)`);
  }
  const binary = atob(text.replace(/\s/g, ""));
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  if (buffer.byteLength < 100) throw new Error(`GLB ${url}: binário truncado`);
  const gltf = await new GLTFLoader().parseAsync(buffer, "");
  let found: THREE.Mesh | null = null;
  gltf.scene.traverse((obj) => {
    if (!found && obj instanceof THREE.Mesh) found = obj;
  });
  if (!found) throw new Error(`sem malha em ${url}`);
  const pos = ((found as THREE.Mesh).geometry as THREE.BufferGeometry).getAttribute("position");
  if (!pos || pos.count === 0) throw new Error(`malha vazia em ${url}`);
  return found;
}

/** Converte o material do GLB p/ físico preservando atlas/ORM. */
function physicalFromStandard(
  source: THREE.MeshStandardMaterial,
  patch: Partial<THREE.MeshPhysicalMaterial>,
): THREE.MeshPhysicalMaterial {
  const material = new THREE.MeshPhysicalMaterial();
  material.map = source.map;
  material.normalMap = source.normalMap;
  material.normalScale.copy(source.normalScale);
  material.roughnessMap = source.roughnessMap;
  material.metalnessMap = source.metalnessMap;
  material.aoMap = source.aoMap;
  material.emissiveMap = source.emissiveMap;
  material.emissive.copy(source.emissive);
  material.alphaMap = source.alphaMap;
  material.color.copy(source.color);
  material.transparent = source.transparent;
  material.alphaTest = source.alphaTest;
  material.side = source.side;
  Object.assign(material, patch);
  return material;
}

/** Substitui o avatar procedural pelo modelo GLB rigado (hero). */
export async function loadHeroModel(avatar: Avatar): Promise<void> {
  const source = await loadFirstMesh("models/avatar.glb");
  const geometry = (source.geometry as THREE.BufferGeometry).clone();
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!.clone();
  const height = box.max.y - box.min.y;
  const scale = 1.75 / height;
  geometry.scale(scale, scale, scale);
  // Recentra XZ pela bbox (origem do GLB nem sempre é o centro
  // do corpo; sem isso o avatar anda deslocado da colisão).
  geometry.translate(
    -((box.min.x + box.max.x) / 2) * scale,
    -box.min.y * scale,
    -((box.min.z + box.max.z) / 2) * scale,
  );
  const smoothGeometry = smoothNormals(geometry);
  // ORM por região pintado no GLB (tools/customize_models.py):
  // fatores em 1 para não atenuar pele/tecido/jeans. Sheen contido
  // (material único: pele, camiseta e jeans) simula espalhamento
  // de pele/tecido sob sol; env compensa o environmentIntensity
  // global do main.
  const material = physicalFromStandard(
    source.material as THREE.MeshStandardMaterial,
    {
      roughness: 1, metalness: 1, envMapIntensity: 0.72,
      sheen: 0.25, sheenRoughness: 0.6,
      sheenColor: new THREE.Color(0xf3e6d4),
      clearcoat: 0.03, clearcoatRoughness: 0.55,
    },
  );
  if (material.map) material.map.anisotropy = 8;
  if (material.roughnessMap) material.roughnessMap.anisotropy = 4;
  const rig = buildRig(smoothGeometry, material);
  addAccessories(rig);
  addHairAndBeard(rig);
  addAvatarParts(rig);

  avatar.group.clear();
  const blob = blobShadow(0.86, 0.96, 0.97, "avatar"); // núcleo nos pés
  const blobMat = blob.material as THREE.MeshBasicMaterial;
  avatar.group.add(blob);
  avatar.group.add(rig.mesh);
  let phase = 0;
  let idle = 0;
  let ampCur = 0;
  let airCur = 0;
  let groundWorldY: number | null = null;
  const worldPos = new THREE.Vector3();
  avatar.update = (dt, speed, grounded) => {
    const step = Math.min(dt, 0.05);
    const moving = speed > 0.15;
    // Cadência amarrada ao passo: comprimento do passo cresce
    // com a velocidade e a fase avança π·v/passo (um ciclo =
    // dois passos); a amplitude é a que esse passo pede para
    // uma perna de 0,94 m, limitada a 0,62 rad (antes 0,74
    // andando rápido e 0,92 correndo, com cadência solta).
    // Parado ou no ar a fase congela; amplitude e pose aérea
    // são suavizadas com lerp exponencial (sem tranco ao
    // arrancar/parar/pular/pousar).
    const stride = THREE.MathUtils.clamp(0.45 + speed * 0.21, 0.55, 2.25);
    if (grounded && moving) phase += step * Math.PI * speed / stride;
    const ampTarget = grounded
      ? (moving
        ? Math.min(0.62, Math.asin(THREE.MathUtils.clamp(stride / 1.88, 0, 0.85)))
          * smooth(0.1, 0.7, speed)
        : 0)
      : ampCur;
    ampCur += (ampTarget - ampCur) * (1 - Math.exp(-step * 7));
    airCur += ((grounded ? 0 : 1) - airCur) * (1 - Math.exp(-step * 10));
    animateRig(rig, phase, ampCur, airCur);
    idle += step;
    const idleBlend = (1 - Math.min(1, ampCur / 0.25)) * (1 - airCur);
    rig.bones.spine.rotation.x += Math.sin(idle * 1.6) * 0.012 * idleBlend;
    // Refino 17: parado troca o peso de pé (quadril deriva
    // devagar) em vez de só girar a cabeça em seno.
    rig.bones.hips.position.x =
      Math.sin(idle * 0.32) * 0.022 * idleBlend;
    rig.bones.hips.rotation.z =
      Math.sin(idle * 0.32 + 0.6) * 0.02 * idleBlend;
    rig.bones.head.rotation.y = Math.sin(idle * 0.45) * 0.22 * idleBlend;
    // Sombra blob presa ao solo: o grupo sobe no pulo, então o
    // blob compensa em y local, espalha e clareia com a altura.
    avatar.group.updateWorldMatrix(true, false);
    avatar.group.getWorldPosition(worldPos);
    if (grounded || groundWorldY === null) groundWorldY = worldPos.y;
    const height = grounded ? 0 : Math.max(0, worldPos.y - groundWorldY);
    blob.position.y = 0.02 - height;
    const spread = 1 + height * 0.22;
    blob.scale.set(spread, spread, 1);
    blobMat.opacity = 0.97 / (1 + height * 0.9);
  };
  avatar.updateIdle = (dt) => {
    idle += dt;
    animateRig(rig, 0, 0, 0);
    blob.position.y = 0.02;
    blob.scale.set(1, 1, 1);
    blobMat.opacity = 0.97;
    rig.bones.hips.position.x = Math.sin(idle * 0.32) * 0.022;
    rig.bones.spine.rotation.x = Math.sin(idle * 1.6) * 0.014;
    // Refino 20: olhar ocasional (giro+inclinação defasados) e
    // antebraços respirando fora de fase — dentro do rig/peças
    // existentes, sem morph facial nem mão articulada novos
    // (limite do GLB declarado no roadmap).
    rig.bones.head.rotation.y = Math.sin(idle * 0.45) * 0.28 +
      Math.sin(idle * 0.13 + 1.7) * 0.14;
    rig.bones.head.rotation.x = Math.sin(idle * 0.31 + 0.6) * 0.05;
    rig.bones.upperArmL.rotation.x = -0.35 +
      Math.sin(idle * 1.6) * 0.02;
    rig.bones.upperArmR.rotation.x = -0.35 -
      Math.sin(idle * 1.6 + 0.4) * 0.02;
    rig.bones.forearmL.rotation.x = -0.85 +
      Math.sin(idle * 0.9 + 0.8) * 0.045;
    rig.bones.forearmR.rotation.x = -0.85 +
      Math.sin(idle * 0.9 + 2.4) * 0.045;
  };
}

/** Banda de rodagem: sulcos desenhados em canvas (mapa + relevo). */
function treadTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128; canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#191b1e";
  ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = "#0b0c0e";
  // Sulcos circunferenciais e transversais inclinados.
  for (const y of [10, 30, 50]) ctx.fillRect(0, y, 128, 5);
  for (let x = -16; x < 144; x += 16) {
    ctx.save();
    ctx.translate(x, 32);
    ctx.rotate(0.5);
    ctx.fillRect(-3, -34, 6, 68);
    ctx.restore();
  }
  ctx.fillStyle = "rgba(210,220,230,0.10)";
  for (let x = 0; x < 128; x += 16) ctx.fillRect(x, 0, 2, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(18, 2);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/**
 * Rodas de liga multirraios que giram/viram sobre o modelo do
 * carro. Retorna a roda girante (pneu/aro/disco/porcas) e o
 * grupo fixo das pinças de freio: a pinça é presa ao pivot da
 * direção, não à roda — ela vira com a direção mas não gira
 * junto com a roda.
 */
function buildWheel(): { wheel: THREE.Mesh; fixed: THREE.Group } {
  const fixed = new THREE.Group();
  const tireGeo = new THREE.TorusGeometry(0.252, 0.081, 12, 32);
  tireGeo.rotateY(Math.PI / 2);
  const tread = treadTexture();
  const wheel = new THREE.Mesh(tireGeo, new THREE.MeshStandardMaterial({
    map: tread, bumpMap: tread, bumpScale: 0.6, roughness: 0.94,
  }));
  const chrome = new THREE.MeshStandardMaterial({
    color: 0xb7bec6, roughness: 0.32, metalness: 0.88,
  });
  const lipGeo = new THREE.TorusGeometry(0.205, 0.020, 8, 28);
  lipGeo.rotateY(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.07, 16);
  hubGeo.rotateZ(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(0.042, 0.205, 0.034);
  spokeGeo.translate(0, 0.112, 0);
  // Disco de freio ventilado + pinça vermelha atrás dos raios.
  const discGeo = new THREE.CylinderGeometry(0.128, 0.128, 0.024, 28);
  discGeo.rotateZ(Math.PI / 2);
  const discMat = new THREE.MeshStandardMaterial({
    color: 0x8b9096, roughness: 0.38, metalness: 0.85,
  });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: 0xb01e16, roughness: 0.4, metalness: 0.2,
  });
  for (const side of [-1, 1]) {
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.x = side * 0.038;
    const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.11, 0.07), caliperMat);
    caliper.position.set(side * 0.042, 0.055, 0.095);
    caliper.rotation.x = 0.5;
    const lip = new THREE.Mesh(lipGeo, chrome);
    lip.position.x = side * 0.062;
    const hub = new THREE.Mesh(hubGeo, chrome);
    hub.position.x = side * 0.062;
    wheel.add(disc, lip, hub);
    fixed.add(caliper);
    for (let i = 0; i < 10; i++) {
      const spoke = new THREE.Mesh(spokeGeo, chrome);
      spoke.position.x = side * 0.062;
      spoke.rotation.x = (i / 10) * Math.PI * 2;
      wheel.add(spoke);
    }
    // Porcas da roda.
    for (let i = 0; i < 5; i++) {
      const nut = new THREE.Mesh(
        new THREE.CylinderGeometry(0.011, 0.011, 0.02, 6).rotateZ(Math.PI / 2), discMat,
      );
      const a = (i / 5) * Math.PI * 2;
      nut.position.set(side * 0.098, Math.cos(a) * 0.032, Math.sin(a) * 0.032);
      wheel.add(nut);
    }
  }
  // Refino 12: válvula do pneu e tampa central do cubo nas duas
  // faces (a roda é simétrica), fundidos por material. Parafusos
  // (porcas) e pinça já existiam e foram conferidos.
  const capGeos: THREE.BufferGeometry[] = [];
  const valveGeos: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    capGeos.push(placed(
      new THREE.CylinderGeometry(0.028, 0.028, 0.012, 16).rotateZ(Math.PI / 2),
      side * 0.098, 0, 0,
    ));
    valveGeos.push(placed(
      new THREE.CylinderGeometry(0.0055, 0.0065, 0.034, 8),
      side * 0.078, 0.188, 0.078, 0.4, 0, side * 0.55,
    ));
  }
  wheel.add(fused(capGeos, chrome));
  wheel.add(fused(valveGeos, new THREE.MeshStandardMaterial({
    color: 0x17191c, roughness: 0.8,
  })));
  wheel.castShadow = true;
  fixed.traverse((obj) => {
    if (obj instanceof THREE.Mesh) obj.castShadow = true;
  });
  return { wheel, fixed };
}

/** Placa genérica desenhada em canvas (sem número real). */
function plateTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256; canvas.height = 84;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#f4f6f8";
  ctx.fillRect(0, 0, 256, 84);
  ctx.fillStyle = "#2456a6";
  ctx.fillRect(0, 0, 256, 16);
  // Refino 12: placa branca sem texto nenhum (nem faixa
  // escrita) — só faixa azul lisa, campo vazio e moldura.
  ctx.strokeStyle = "#9aa3ab";
  ctx.lineWidth = 4;
  ctx.strokeRect(3, 3, 250, 78);
  // Placa em branco como no conceito do dono (sem número inventado):
  // só faixa azul e moldura, campo vazio.
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/**
 * Vidro trapezoidal (para-brisa/vigia): forma no plano local XY,
 * largura da base e do topo diferentes, como na referência.
 */
function trapezoidGlass(
  baseWidth: number, topWidth: number, height: number,
  material: THREE.Material,
): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(-baseWidth / 2, -height / 2);
  shape.lineTo(baseWidth / 2, -height / 2);
  shape.lineTo(topWidth / 2, height / 2);
  shape.lineTo(-topWidth / 2, height / 2);
  shape.closePath();
  return new THREE.Mesh(new THREE.ShapeGeometry(shape), material);
}

/**
 * Vidro lateral a partir do contorno (z,y) da cabine real: a malha
 * estreita de x≈0,65 na cintura para x≈0,53 no teto, então o vidro
 * acompanha essa inclinação em vez de flutuar como caixa.
 */
function sideGlass(
  points: [number, number][], side: number, material: THREE.Material,
): THREE.Mesh {
  const shape = new THREE.Shape();
  points.forEach(([z, y], i) => {
    if (i === 0) shape.moveTo(z, y);
    else shape.lineTo(z, y);
  });
  shape.closePath();
  const geometry = new THREE.ShapeGeometry(shape);
  geometry.rotateY(-Math.PI / 2); // shape x -> mundo z
  const pos = geometry.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    pos.setX(i, side * (0.656 - (y - 1.04) * 0.27));
  }
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, material);
}

/**
 * Detalhes da referência em volume sobre o GLB. Posições conferidas
 * contra a superfície real da malha escalada (3,82 x 1,66 x 1,54,
 * frente +z): laterais das portas x≈0,725, cabine x≈0,65→0,53,
 * frente z≈1,81 na altura da grade e z≈1,90 no para-choque,
 * traseira z≈-1,83/-1,90. No v12 várias peças estavam 0,1-0,2 m
 * fora dessa superfície (flutuando) ou enterradas nela.
 */
function buildCarDetails(): THREE.Group {
  const group = new THREE.Group();
  const trim = new THREE.MeshStandardMaterial({ color: 0x17191c, roughness: 0.6 });
  const paint = new THREE.MeshPhysicalMaterial({
    color: 0xc0161e, roughness: 0.22, metalness: 0,
    clearcoat: 0.9, clearcoatRoughness: 0.10, envMapIntensity: 1.30,
  });
  const chrome = new THREE.MeshStandardMaterial({
    color: 0xd7dde3, roughness: 0.16, metalness: 0.92, envMapIntensity: 2.8,
  });
  const lensMat = new THREE.MeshPhysicalMaterial({
    color: 0xe8f0f4, roughness: 0.05, metalness: 0, transparent: true,
    opacity: 0.20, clearcoat: 1, envMapIntensity: 1.45, depthWrite: false,
  });
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xf2ead2, emissive: 0xffe9a8, emissiveIntensity: 0.35, roughness: 0.35,
  });
  const drlMat = new THREE.MeshStandardMaterial({
    color: 0xdfe9ee, emissive: 0xbfe2ff, emissiveIntensity: 0.7, roughness: 0.3,
  });
  const tailMat = new THREE.MeshPhysicalMaterial({
    color: 0x8c1510, emissive: 0xa81c12, emissiveIntensity: 0.28,
    roughness: 0.16, clearcoat: 1, envMapIntensity: 2.2,
  });
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xc47e28, emissive: 0xb96a14, emissiveIntensity: 0.25, roughness: 0.35,
  });
  const box = (w: number, h: number, d: number, m: THREE.Material) =>
    new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  // Refino 12: detalhes estáticos novos acumulados por material
  // e fundidos no fim (costuras de capô/tampa/portas, lábio do
  // para-choque, difusor, pivôs do limpador, junta da antena,
  // moldura do retrovisor, fechadura) — 3 meshes no total.
  const seamGeos: THREE.BufferGeometry[] = [];
  const trimGeos: THREE.BufferGeometry[] = [];
  const paintGeos: THREE.BufferGeometry[] = [];
  const seamBox = (
    w: number, h: number, d: number, x: number, y: number, z: number,
    rx = 0,
  ): void => {
    seamGeos.push(placed(new THREE.BoxGeometry(w, h, d), x, y, z, rx));
  };

  // Painel por perfil lateral (z,y) extrudado na largura, como
  // o profile() do carro procedural: shape x vira mundo z.
  const profilePanel = (
    points: [number, number][], width: number, material: THREE.Material,
    bevel = 0.012,
  ): THREE.Mesh => {
    const shape = new THREE.Shape();
    points.forEach(([z, y], i) => {
      if (i === 0) shape.moveTo(z, y);
      else shape.lineTo(z, y);
    });
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: width, bevelEnabled: true,
      bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2,
      steps: 1,
    });
    geometry.rotateY(-Math.PI / 2);
    geometry.translate(width / 2, 0, 0);
    return new THREE.Mesh(geometry, material);
  };

  // ---- Fechamento da carroceria (Refino 9) ----
  // A casca GLB tem recortes no alpha da textura (vidros) e o
  // screenshot externo mostrava tampa/vidro traseiro ausentes
  // expondo o interior/estepe e o vão do capô com motor preto.
  // Painéis sólidos nas superfícies medidas fecham os vãos sem
  // depender do alpha: capô pintado seguindo a inclinação
  // (y 1,005 em z=0,92 -> 0,885 em z=1,66, borda frontal acima
  // da grade), tampa traseira pintada + vidro escuro inset
  // sobre o plano da vigia (topo y1,45/z-1,36 -> base
  // y1,05/z-1,78, acima das lanternas) e núcleo escuro da
  // cabine recuado do vidro, para nenhuma vista externa
  // atravessar a cabine oca. Na câmera interior o main oculta
  // tudo que não é cockpit, então nada bloqueia o olho.
  const hoodPanel = profilePanel([
    [1.76, 0.835], [1.66, 0.885], [1.10, 0.97], [0.92, 1.005],
    [0.90, 0.96], [1.62, 0.83], [1.72, 0.79],
  ], 1.12, paint);
  hoodPanel.name = "hood-panel";
  const hatchFrame = profilePanel([
    [-1.34, 1.455], [-1.80, 1.055], [-1.74, 1.015], [-1.28, 1.395],
  ], 1.10, paint);
  hatchFrame.name = "hatch-frame";
  const hatchGlass = profilePanel([
    [-1.37, 1.44], [-1.79, 1.07], [-1.76, 1.04], [-1.34, 1.40],
  ], 0.96, new THREE.MeshPhysicalMaterial({
    color: 0x101c26, roughness: 0.08, metalness: 0,
    clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.4,
  }), 0.008);
  hatchGlass.name = "hatch-glass";
  const cabinCore = profilePanel([
    [0.80, 0.98], [0.24, 1.40], [-1.00, 1.42], [-1.60, 1.02],
    [-1.64, 0.58], [0.80, 0.58],
  ], 1.04, new THREE.MeshStandardMaterial({
    color: 0x14171c, roughness: 0.95,
  }), 0.02);
  cabinCore.name = "cabin-core";
  group.add(hoodPanel, hatchFrame, hatchGlass, cabinCore);

  // Grade preta horizontal entre os faróis, inclinada acompanhando
  // a frente (z recua de 1,81 em y=0,75 para 1,76 em y=0,85).
  const grilleGroup = new THREE.Group();
  grilleGroup.position.set(0, 0.778, 1.782);
  grilleGroup.rotation.x = -0.34;
  grilleGroup.add(box(0.52, 0.088, 0.04, trim));
  for (let i = 0; i < 3; i++) {
    const slat = box(0.50, 0.012, 0.012, new THREE.MeshStandardMaterial({
      color: 0x2e3238, roughness: 0.5, metalness: 0.3,
    }));
    slat.position.set(0, -0.027 + i * 0.027, 0.024);
    grilleGroup.add(slat);
  }
  // Sem emblema: grade preta lisa como na referência genérica.
  group.add(grilleGroup);
  // Entrada de ar inferior larga com filetes, rente ao para-choque
  // (z≈1,90 no centro, 1,87 nas pontas em y=0,45).
  const intakeGroup = new THREE.Group();
  intakeGroup.position.set(0, 0.415, 1.868);
  intakeGroup.rotation.x = 0.20;
  intakeGroup.add(box(0.68, 0.145, 0.04, trim));
  for (let i = 0; i < 3; i++) {
    const slat = box(0.64, 0.014, 0.012, new THREE.MeshStandardMaterial({
      color: 0x33383f, roughness: 0.5,
    }));
    slat.position.set(0, -0.042 + i * 0.042, 0.024);
    intakeGroup.add(slat);
  }
  group.add(intakeGroup);
  // Para-choque inferior preto (frente e traseira) + escapamento.
  const frontValance = box(0.92, 0.10, 0.05, trim);
  frontValance.position.set(0, 0.27, 1.815);
  frontValance.rotation.x = 0.22;
  const rearValance = box(0.96, 0.14, 0.05, trim);
  rearValance.position.set(0, 0.32, -1.838);
  rearValance.rotation.x = -0.18;
  group.add(frontValance, rearValance);
  const exhaust = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.036, 0.10, 14).rotateX(Math.PI / 2), chrome,
  );
  exhaust.position.set(0.50, 0.24, -1.845);
  const exhaustHole = new THREE.Mesh(
    new THREE.CircleGeometry(0.025, 14),
    new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 0.9 }),
  );
  exhaustHole.position.set(0.50, 0.24, -1.897);
  exhaustHole.rotation.y = Math.PI;
  group.add(exhaust, exhaustHole);

  for (const side of [-1, 1]) {
    // Farol angular abraçando o canto: grupo inclinado seguindo a
    // curvatura da frente (z cai de 1,79 no centro p/ 1,47 no canto).
    const head = new THREE.Group();
    head.position.set(side * 0.49, 0.800, 1.575);
    head.rotation.y = side * 0.58;
    head.rotation.x = -0.52; // topo recuado, seguindo o capô
    // Carcaça afilada (ponta externa mais baixa/estreita) extrudada
    // fina, assentada na curva — sem bloco no canto (v14).
    const headShape = new THREE.Shape();
    headShape.moveTo(-side * 0.17, -0.052);
    headShape.lineTo(side * 0.10, -0.046);
    headShape.quadraticCurveTo(side * 0.175, -0.030, side * 0.168, 0.012);
    headShape.quadraticCurveTo(side * 0.16, 0.042, side * 0.08, 0.050);
    headShape.lineTo(-side * 0.17, 0.054);
    headShape.quadraticCurveTo(-side * 0.185, 0, -side * 0.17, -0.052);
    const housingGeo = new THREE.ExtrudeGeometry(headShape, {
      depth: 0.032, bevelEnabled: true, bevelThickness: 0.008,
      bevelSize: 0.008, bevelSegments: 2,
    });
    housingGeo.translate(0, 0, -0.016);
    head.add(new THREE.Mesh(housingGeo, trim));
    // Refletores internos cônicos + lâmpadas.
    for (const [dx, rad] of [[-0.09, 0.054], [0.072, 0.042]] as const) {
      const reflector = new THREE.Mesh(
        new THREE.CylinderGeometry(rad * 0.45, rad, 0.055, 20, 1, true)
          .rotateX(Math.PI / 2),
        new THREE.MeshStandardMaterial({
          color: 0xe8edf2, roughness: 0.12, metalness: 0.95,
          side: THREE.DoubleSide, envMapIntensity: 1.4,
        }),
      );
      reflector.position.set(side * dx, 0.004, 0.036);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.42, 12, 8), bulbMat);
      bulb.position.set(side * dx, 0.004, 0.045);
      head.add(reflector, bulb);
    }
    // Refino 12: projetor no refletor principal (barril +
    // anel cromados fundidos, lente convexa emissiva) e
    // sobrancelha cromada sobre os refletores.
    const projectorChrome = fused([
      placed(
        new THREE.CylinderGeometry(0.030, 0.037, 0.032, 18, 1, true)
          .rotateX(Math.PI / 2),
        -side * 0.09, 0.004, 0.048,
      ),
      placed(
        new THREE.TorusGeometry(0.032, 0.005, 6, 20),
        -side * 0.09, 0.004, 0.060,
      ),
      placed(new THREE.BoxGeometry(0.30, 0.008, 0.010), -side * 0.01, 0.048, 0.040),
    ], chrome);
    const projectorLens = new THREE.Mesh(
      new THREE.SphereGeometry(0.026, 16, 12), drlMat,
    );
    projectorLens.scale.set(1, 1, 0.55);
    projectorLens.position.set(-side * 0.09, 0.004, 0.060);
    head.add(projectorChrome, projectorLens);
    // DRL segmentado na borda inferior (5 segmentos fundidos,
    // mesmo mesh de antes) + seta na ponta externa.
    const drlGeos: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 5; i++) {
      drlGeos.push(placed(
        new THREE.BoxGeometry(0.052, 0.016, 0.014),
        -side * 0.02 + (i - 2) * 0.062, -0.044, 0.046,
      ));
    }
    const indicator = box(0.09, 0.045, 0.016, amberMat);
    indicator.position.set(side * 0.133, 0.018, 0.042);
    // Lente transparente sobre o conjunto.
    const headLens = box(0.32, 0.092, 0.010, lensMat);
    headLens.position.z = 0.038;
    head.add(fused(drlGeos, drlMat), indicator, headLens);
    group.add(head);

    // Neblina redondo em moldura preta no para-choque.
    const fogGroup = new THREE.Group();
    fogGroup.position.set(side * 0.57, 0.42, 1.718);
    fogGroup.rotation.y = side * 0.75;
    fogGroup.add(box(0.19, 0.13, 0.045, trim));
    const fogReflector = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.052, 0.045, 18, 1, true)
        .rotateX(Math.PI / 2),
      chrome,
    );
    fogReflector.position.z = 0.026;
    const fogLens = new THREE.Mesh(
      new THREE.CircleGeometry(0.052, 18), lensMat,
    );
    fogLens.position.z = 0.050;
    const fogBulb = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), bulbMat);
    fogBulb.position.z = 0.032;
    fogGroup.add(fogReflector, fogLens, fogBulb);
    group.add(fogGroup);

    // Lanterna traseira segmentada abraçando o canto.
    const tail = new THREE.Group();
    tail.position.set(side * 0.47, 0.95, -1.72);
    tail.rotation.y = -side * 0.38;
    tail.add(box(0.32, 0.16, 0.055, tailMat));
    for (let i = 0; i < 3; i++) {
      const segment = box(0.095, 0.14, 0.014, new THREE.MeshPhysicalMaterial({
        color: i === 1 ? 0xd8dee2 : 0xb02018,
        emissive: i === 1 ? 0x555f66 : 0xc02418,
        emissiveIntensity: i === 1 ? 0.12 : 0.4,
        roughness: 0.16, clearcoat: 1,
      }));
      segment.position.set(side * (-0.104 + i * 0.104), 0, -0.031);
      tail.add(segment);
    }
    // Refino 12: filetes refletores internos da lanterna
    // (atrás da lente, fundidos num mesh).
    tail.add(fused([
      placed(new THREE.BoxGeometry(0.30, 0.012, 0.008), 0, 0.048, -0.038),
      placed(new THREE.BoxGeometry(0.30, 0.012, 0.008), 0, -0.048, -0.038),
      placed(new THREE.BoxGeometry(0.30, 0.008, 0.008), 0, 0, -0.038),
    ], chrome));
    const tailLens = box(0.325, 0.165, 0.010, lensMat);
    tailLens.position.z = -0.040;
    tail.add(tailLens);
    group.add(tail);
    const tailSide = box(0.02, 0.15, 0.18, tailMat);
    tailSide.position.set(side * 0.655, 0.95, -1.54);
    tailSide.rotation.y = side * 0.38;
    const reflector = box(0.24, 0.038, 0.028, tailMat);
    reflector.position.set(side * 0.52, 0.44, -1.79);
    reflector.rotation.y = -side * 0.42;
    group.add(tailSide, reflector);

    // Retrovisor sobre o já existente na malha (x≈0,83, z≈0,44):
    // haste, carcaça vermelha e espelho voltado para trás.
    const stalk = box(0.09, 0.035, 0.05, trim);
    stalk.position.set(side * 0.725, 1.03, 0.54);
    stalk.rotation.z = side * 0.25;
    const mirrorShell = box(0.08, 0.125, 0.175, paint);
    mirrorShell.position.set(side * 0.80, 1.07, 0.52);
    const mirrorGlass = box(0.07, 0.11, 0.012, new THREE.MeshStandardMaterial({
      color: 0xcfe0ea, roughness: 0.05, metalness: 0.95, envMapIntensity: 1.6,
    }));
    mirrorGlass.position.set(side * 0.80, 1.07, 0.428);
    const mirrorStripe = box(0.083, 0.018, 0.14, trim);
    mirrorStripe.position.set(side * 0.80, 1.028, 0.52);
    // Refino 12: seta genérica âmbar na face frontal da
    // carcaça e moldura escura atrás do vidro do retrovisor.
    const mirrorIndicator = box(0.070, 0.016, 0.012, amberMat);
    mirrorIndicator.position.set(side * 0.80, 1.052, 0.602);
    trimGeos.push(placed(
      new THREE.BoxGeometry(0.076, 0.120, 0.008), side * 0.80, 1.07, 0.436,
    ));
    group.add(stalk, mirrorShell, mirrorGlass, mirrorStripe, mirrorIndicator);

    // Maçanetas na cor da carroceria, vincos e friso das portas.
    for (const z of [-0.14, -0.92]) {
      const recess = box(0.016, 0.038, 0.18, trim);
      recess.position.set(side * 0.718, 0.880, z);
      const handle = box(0.022, 0.028, 0.155, paint);
      handle.position.set(side * 0.726, 0.886, z);
      group.add(recess, handle);
      // Refino 12: cilindro da fechadura na ponta traseira da
      // maçaneta dianteira (recesso já existia).
      if (z === -0.14) {
        trimGeos.push(placed(
          new THREE.CylinderGeometry(0.0075, 0.0075, 0.012, 10)
            .rotateZ(Math.PI / 2),
          side * 0.738, 0.886, z - 0.062,
        ));
      }
    }
    const crease = box(0.014, 0.028, 1.75, paint);
    crease.position.set(side * 0.723, 0.640, -0.12);
    const rocker = box(0.02, 0.085, 1.55, trim);
    rocker.position.set(side * 0.712, 0.265, -0.12);
    group.add(crease, rocker);
    // Linhas finas de abertura das portas (frente/trás).
    for (const z of [0.58, -0.28, -1.06]) {
      const seam = box(0.010, 0.56, 0.014, new THREE.MeshStandardMaterial({
        color: 0x5d0d10, roughness: 0.6,
      }));
      seam.position.set(side * 0.723, 0.70, z);
      group.add(seam);
    }
    // Caixas de roda escuras (fecham o recorte das rodas originais).
    for (const z of [1.10, -1.35]) {
      const arch = new THREE.Mesh(new THREE.CircleGeometry(0.37, 28),
        new THREE.MeshStandardMaterial({ color: 0x101114, roughness: 0.95 }));
      arch.position.set(side * 0.675, 0.342, z);
      arch.rotation.y = side * Math.PI / 2;
      const tub = new THREE.Mesh(
        new THREE.CylinderGeometry(0.37, 0.37, 0.30, 24, 1, true).rotateZ(Math.PI / 2),
        new THREE.MeshStandardMaterial({
          color: 0x141518, roughness: 0.95, side: THREE.DoubleSide,
        }),
      );
      tub.position.set(side * 0.60, 0.342, z);
      // Arco do para-lama na cor da carroceria.
      const archLip = new THREE.Mesh(
        new THREE.TorusGeometry(0.37, 0.022, 8, 24, Math.PI), paint,
      );
      archLip.position.set(side * 0.722, 0.342, z);
      archLip.rotation.y = Math.PI / 2;
      group.add(arch, tub, archLip);
    }
  }

  // Antena shark no teto traseiro + aerofólio com brake-light.
  const sharkShape = new THREE.Shape();
  sharkShape.moveTo(-0.09, 0);
  sharkShape.quadraticCurveTo(0.0, 0.052, 0.085, 0.008);
  sharkShape.lineTo(0.09, 0);
  sharkShape.closePath();
  const sharkGeo = new THREE.ExtrudeGeometry(sharkShape, {
    depth: 0.028, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006,
  });
  sharkGeo.rotateY(-Math.PI / 2);
  const shark = new THREE.Mesh(sharkGeo, paint);
  shark.position.set(0.014, 1.50, -1.02);
  group.add(shark);
  const spoiler = box(0.76, 0.018, 0.09, paint);
  spoiler.position.set(0, 1.458, -1.40);
  spoiler.rotation.x = 0.32;
  const brakeLight = box(0.36, 0.022, 0.014, tailMat);
  brakeLight.position.set(0, 1.44, -1.445);
  brakeLight.rotation.x = 0.32;
  group.add(spoiler, brakeLight);

  // Vidros com formato certo e reflexo de ambiente.
  const glassMat = new THREE.MeshPhysicalMaterial({
    name: "car-glass28",
    color: 0x16242f, roughness: 0.06, metalness: 0,
    transparent: true, opacity: 0.62, depthWrite: false,
    side: THREE.DoubleSide, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.40,
  });
  // Para-brisa rente à superfície: base (y1,06 z0,98) -> topo
  // (y1,50 z0,22); sem moldura em caixa (a vedação já está na
  // textura da carroceria).
  const windshield = trapezoidGlass(1.20, 1.02, 0.88, glassMat);
  windshield.name = "windshield-glass28";
  windshield.position.set(0, 1.28, 0.60);
  windshield.rotation.x = -1.047;
  // Vigia traseiro: topo (y1,47 z-1,38) -> base (y1,04 z-1,82).
  const rearGlass = trapezoidGlass(1.00, 0.84, 0.58, glassMat);
  rearGlass.name = "rear-glass28";
  rearGlass.position.set(0, 1.26, -1.58);
  rearGlass.rotation.x = 0.80;
  group.add(windshield, rearGlass);
  for (const side of [-1, 1]) {
    // Janela dianteira, traseira e vigia lateral, com coluna B preta.
    for (const points of [
      [[0.60, 1.05], [0.30, 1.435], [-0.22, 1.445], [-0.22, 1.05]],
      [[-0.34, 1.445], [-0.98, 1.44], [-0.98, 1.05], [-0.34, 1.05]],
      [[-1.04, 1.435], [-1.24, 1.06], [-1.04, 1.05]],
    ] as [number, number][][]) {
      const pane = sideGlass(points, side, glassMat);
      pane.name = "side-glass28";
      group.add(pane);
    }
    const pillarB = box(0.03, 0.42, 0.10, trim);
    pillarB.position.set(side * 0.592, 1.245, -0.28);
    pillarB.rotation.z = side * 0.26;
    const beltTrim = box(0.02, 0.03, 1.75, trim);
    beltTrim.position.set(side * 0.688, 1.032, -0.25);
    group.add(pillarB, beltTrim);
  }

  // Limpadores: dois na base do para-brisa, um na vigia traseira.
  for (const side of [-1, 1]) {
    const arm = box(0.014, 0.008, 0.18, trim);
    arm.name = "wiper28";
    arm.position.set(side * 0.30, 1.065, 0.955);
    arm.rotation.set(-1.047, side * 0.22, 0);
    const blade = box(0.50, 0.013, 0.026, trim);
    blade.name = "wiper28";
    blade.position.set(side * 0.31, 1.10, 0.925);
    blade.rotation.x = -1.047;
    group.add(arm, blade);
  }
  const rearArm = box(0.013, 0.008, 0.16, trim);
  rearArm.position.set(0.20, 1.11, -1.765);
  rearArm.rotation.set(0.80, -0.5, 0);
  const rearBlade = box(0.36, 0.011, 0.022, trim);
  rearBlade.position.set(0.22, 1.125, -1.745);
  rearBlade.rotation.set(0.80, -0.18, 0);
  group.add(rearArm, rearBlade);

  // ---- Refino 12: costuras e arremates fundidos ----
  for (const side of [-1, 1]) {
    // Costura do capô seguindo a inclinação do painel
    // (y 1,008 em z=0,93 -> 0,892 em z=1,64) e da tampa
    // traseira ao lado do vidro (y 1,45/z-1,36 -> 1,06/-1,79).
    seamBox(0.012, 0.008, 0.72, side * 0.565, 0.950, 1.285, 0.161);
    seamBox(0.012, 0.008, 0.60, side * 0.555, 1.255, -1.575, -0.737);
    // Costura inferior das portas e saia pintada sobre a
    // soleira preta existente.
    seamBox(0.010, 0.012, 1.62, side * 0.724, 0.375, -0.24);
    paintGeos.push(placed(
      new THREE.BoxGeometry(0.018, 0.030, 1.55), side * 0.718, 0.325, -0.12,
    ));
    // Pivô e borracha do limpador dianteiro.
    trimGeos.push(placed(
      new THREE.CylinderGeometry(0.016, 0.018, 0.022, 10),
      side * 0.30, 1.055, 0.962, -1.047,
    ));
    trimGeos.push(placed(
      new THREE.BoxGeometry(0.50, 0.006, 0.012), side * 0.31, 1.092, 0.928, -1.047,
    ));
  }
  // Tampa do tanque (contorno) no para-lama traseiro direito.
  seamGeos.push(placed(
    new THREE.TorusGeometry(0.055, 0.006, 6, 20),
    0.712, 0.88, -1.28, 0, Math.PI / 2,
  ));
  // Lábio inferior do para-choque dianteiro e aletas do
  // difusor traseiro; junta da antena shark; pivô do
  // limpador traseiro.
  trimGeos.push(placed(new THREE.BoxGeometry(1.05, 0.035, 0.06), 0, 0.205, 1.83, 0.22));
  for (let i = 0; i < 4; i++) {
    trimGeos.push(placed(
      new THREE.BoxGeometry(0.014, 0.09, 0.07), -0.30 + i * 0.20, 0.26, -1.855, -0.18,
    ));
  }
  trimGeos.push(placed(new THREE.BoxGeometry(0.05, 0.012, 0.20), 0, 1.498, -1.02));
  trimGeos.push(placed(
    new THREE.CylinderGeometry(0.015, 0.017, 0.020, 10),
    0.20, 1.105, -1.772, 0.80,
  ));
  group.add(
    fused(seamGeos, new THREE.MeshStandardMaterial({
      color: 0x5d0d10, roughness: 0.6,
    })),
    fused(trimGeos, trim),
    fused(paintGeos, paint),
  );

  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      const material = obj.material as THREE.Material;
      obj.castShadow = !material.transparent;
    }
  });
  return group;
}

/** Substitui o carro procedural pelo hatch GLB vermelho. */
export async function loadCarModel(car: Car): Promise<void> {
  const source = await loadFirstMesh("models/carro.glb");
  const geometry = (source.geometry as THREE.BufferGeometry).clone();
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!.clone();
  const size = new THREE.Vector3();
  box.getSize(size);
  if (![size.x, size.y, size.z].every((v) => Number.isFinite(v) && v > 0.01)) {
    throw new Error(`GLB do carro: bbox inválida ${size.x}x${size.y}x${size.z}`);
  }
  // Proporção de hatch compacto real (Refino 8): 3,98 m de
  // comprimento, 1,76 m de largura, 1,47 m de altura. Antes
  // 3,82 x 1,66 x 1,50 lia curto/estreito/alto — carro de
  // brinquedo ao lado do avatar de 1,75 m e dos NPCs.
  const CAR_W = 1.76, CAR_H = 1.47, CAR_L = 3.98;
  geometry.scale(CAR_W / size.x, CAR_H / size.y, CAR_L / size.z);
  // Recentra XZ pela bbox antes de aplicar: a origem do GLB pode
  // vir fora do centro e o carro nascia deslocado da colisão/
  // rodas (que são posicionadas no centro do grupo).
  geometry.translate(
    -((box.min.x + box.max.x) / 2) * (CAR_W / size.x),
    -box.min.y * (CAR_H / size.y),
    -((box.min.z + box.max.z) / 2) * (CAR_L / size.z),
  );
  geometry.computeBoundingBox();
  const fitted = geometry.boundingBox!;
  const fittedSize = fitted.getSize(new THREE.Vector3());
  if (Math.abs(fittedSize.x - CAR_W) > 0.05 ||
      Math.abs(fittedSize.z - CAR_L) > 0.05 ||
      Math.abs(fitted.min.y) > 0.05) {
    throw new Error(`GLB do carro: escala/recentro fora do esperado (${fittedSize.x.toFixed(2)}x${fittedSize.y.toFixed(2)}x${fittedSize.z.toFixed(2)})`);
  }
  const smoothGeometry = smoothNormals(geometry);
  // ORM por região (pintura/plástico/lente) já vem no GLB.
  // Clearcoat 0,7 dá o verniz da pintura vermelha do conceito sem
  // envernizar plástico/lente; env compensa o global do main.
  const material = physicalFromStandard(
    source.material as THREE.MeshStandardMaterial,
    {
      roughness: 1, metalness: 1, envMapIntensity: 1.30,
      alphaTest: 0.5, // vidros recortados no alpha da textura
      clearcoat: 0.85, clearcoatRoughness: 0.10,
    },
  );
  if (material.map) material.map.anisotropy = 8;
  const body = new THREE.Mesh(smoothGeometry, material);
  body.castShadow = true;

  // Troca atômica: monta tudo num grupo de staging e só limpa o
  // procedural depois que corpo/detalhes/cockpit/rodas/placas
  // existirem e validarem — qualquer throw antes daqui mantém o
  // carro procedural visível (fallback nunca some).
  const staging = new THREE.Group();
  staging.add(blobShadow(2.08, 4.34, 0.92));
  staging.add(body);
  const details = buildCarDetails();
  // Detalhes medidos contra a malha antiga (1,66 x 1,54 x 3,82)
  // acompanham a nova escala nos três eixos: farol/grade/vidro/
  // maçaneta continuam sobre a superfície e o arco da caixa de
  // roda continua centrado no pivot (0,342 x 1,47/1,54 = 0,326,
  // a 7 mm do centro da roda — dentro da espessura do arco).
  details.scale.set(CAR_W / 1.66, CAR_H / 1.54, CAR_L / 3.82);
  staging.add(details);
  const cockpit = buildCockpit();
  // Cockpit sem scaleY (não achata volante/bancos): desce
  // 0,038 m para o header (y=1,48) ficar em 1,442, como ficava
  // escalado, sob o teto de 1,50 m. Com isso o centro do
  // volante fica em y=0,992 e o topo do painel em y≈1,013.
  // OLHO P/ MAIN: usar (0.38, 1.27, -0.20) no lugar de
  // (0.38, 1.28, -0.20), mantendo a mesma relação olho/
  // volante/painel de antes.
  cockpit.group.position.y = -0.038;
  staging.add(cockpit.group);
  const newWheels: THREE.Mesh[] = [];
  const newFrontPivots: THREE.Group[] = [];
  // Eixos do modelo reescalados com a carroceria: bitola
  // x ±0,694 (face externa do pneu rente à lateral) e entre-eixos
  // 2,55 m (z=1,146 / -1,407), como hatch compacto real.
  for (const [x, z, front] of [
    [-0.694, 1.146, true], [0.694, 1.146, true],
    [-0.694, -1.407, false], [0.694, -1.407, false],
  ] as const) {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.333, z);
    const { wheel, fixed } = buildWheel();
    // Pinça no pivot (vira com a direção, não gira com a roda).
    pivot.add(wheel, fixed);
    staging.add(pivot);
    newWheels.push(wheel);
    if (front) newFrontPivots.push(pivot);
  }
  // Placas genéricas com textura canvas (frente/traseira).
  const plateMat = new THREE.MeshStandardMaterial({
    map: plateTexture(), roughness: 0.45,
  });
  const plateFrame = new THREE.MeshStandardMaterial({ color: 0x17191c, roughness: 0.6 });
  for (const [z, y] of [[1.975, 0.505], [-1.98, 0.545]] as const) {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.165, 0.018), plateFrame);
    frame.position.set(0, y, z * 0.998);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.145, 0.02), plateMat);
    plate.position.set(0, y, z);
    if (z < 0) plate.rotation.y = Math.PI;
    staging.add(frame, plate);
    // Refino 12: parafusos da placa (e luz de placa na
    // traseira) fundidos na moldura — placa branca sem texto.
    const screwGeos: THREE.BufferGeometry[] = [];
    for (const sx of [-0.17, 0.17]) {
      screwGeos.push(placed(
        new THREE.CylinderGeometry(0.008, 0.008, 0.010, 10)
          .rotateX(Math.PI / 2),
        sx, y + 0.045, z + Math.sign(z) * 0.012,
      ));
    }
    if (z < 0) {
      screwGeos.push(placed(
        new THREE.BoxGeometry(0.16, 0.025, 0.02), 0, y + 0.105, z + 0.01,
      ));
    }
    staging.add(fused(screwGeos, plateFrame));
  }
  if (newWheels.length !== 4 || newFrontPivots.length !== 2 ||
      staging.children.length < 8) {
    throw new Error("GLB do carro: montagem incompleta, mantendo o procedural");
  }
  // Commit: a partir daqui nada mais pode falhar.
  car.group.clear();
  for (const child of [...staging.children]) car.group.add(child);
  car.cockpit = cockpit.group;
  car.steeringWheel = cockpit.steeringWheel;
  car.cockpitHands = cockpit.hands;
  car.setSpeedKmh = cockpit.setSpeedKmh;
  car.wheels.length = 0;
  car.wheels.push(...newWheels);
  car.frontPivots.length = 0;
  car.frontPivots.push(...newFrontPivots);
}
