import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

export interface Building {
  id: number;
  name: string | null;
  kind: string;
  height: number;
  base: number;
  polygon: Vec2[];
}

export interface Road {
  id: number;
  name: string | null;
  kind: string;
  width: number;
  points: Vec3[];
}

/**
 * Fidelidade dos casarões e igrejas do Sítio Histórico.
 *
 * Referência visual (fotos reais de Olinda): fachadas em cores vivas
 * (amarelo, azul, verde, rosa, laranja, vermelho) com molduras brancas,
 * portas e janelas em arco com venezianas, cornija branca e telhado
 * inclinado de telha cerâmica. Igrejas brancas com detalhes amarelos,
 * torres sineiras com aberturas em arco, cúpula/pirâmide e cruz.
 *
 * A planta e a posição continuam sendo as reais do OpenStreetMap; o que
 * esta camada adiciona é a arquitetura colonial sobre essa planta.
 * Fora do núcleo histórico, a paleta fica mais sóbria e parte dos
 * telhados é plana, como nos bairros do entorno.
 */

// Centro aproximado do núcleo histórico (Quatro Cantos), em metros locais.
const HISTORIC_CENTER = { x: -33, z: 78 };
const HISTORIC_RADIUS = 720;

/**
 * Paleta colonial realista: as cores de Olinda são vivas na foto, mas
 * o render chapado saturava como desenho. Dessaturar ~20% e baixar
 * um pouco a luz aproxima do reboco caiado sob sol forte.
 */
function muted(hex: number): THREE.Color {
  return new THREE.Color(hex).offsetHSL(0, -0.2, -0.025);
}

const COLONIAL_WALLS = [
  0xf7f1e3, 0xf7f1e3, 0xf3e5c3, // branco / creme (frequentes)
  0xf2c230, 0xe8a13a, // amarelo / ocre
  0x3e7cb1, 0x7fb3d5, // azul
  0x4e9a51, 0x8fbc6b, // verde
  0xe58bb1, 0xd96c85, // rosa
  0xe4572e, 0xc0392b, // laranja / vermelho
  0x39a7a5, 0xf0d9a8, // turquesa / areia
].map((c) => muted(c));

const MODERN_WALLS = [
  0xf2ede2, 0xe8dfce, 0xdfe5e8, 0xe6d5c3, 0xd9e2d0,
  0xead9d9, 0xf6e7c8, 0xd7dee6,
].map((c) => muted(c));

const ROOFS = [0xa65335, 0x9c4a2f, 0xb4653f, 0x8f4630, 0xbb7046]
  .map((c) => muted(c));
const SHUTTERS = [0x2e5e8c, 0x2f6b4f, 0x6b4226, 0xffffff, 0x8c2f39]
  .map((c) => muted(c));
const WHITE = new THREE.Color(0xf1ead9);
const CHURCH_WHITE = new THREE.Color(0xf4efe0);
const CHURCH_YELLOW = muted(0xe9b949);
const DARK = new THREE.Color(0x2b2118);
const PLINTH = new THREE.Color(0x7d7261);

function seeded(id: number, salt = 0): number {
  const x = Math.sin((id + salt * 7919) * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

/** Normal da fachada principal, conferida no mapa real (x=leste, z=sul). */
const CHURCH_FRONT: Record<number, Vec2> = {
  104589661: [-1, 0.15], // Igreja do Carmo: fachada para a praça, a oeste
  129449842: [-0.25, 1], // Catedral da Sé: fachada para o Alto da Sé, ao sul
  9795484: [-1, -0.1], // Mosteiro de São Bento: fachada a oeste
  8162230: [-0.4, 1], // Convento de São Francisco: fachada ao sul
  574202822: [0.2, 1], // Igreja da Misericórdia: fachada ao sul
};

function isChurch(building: Building): boolean {
  if (building.kind === "church") return true;
  const name = (building.name ?? "").toLowerCase();
  return /^(igreja|convento|mosteiro|catedral|capela|santuário|santuario)\b/.test(name);
}

/** Acumula triângulos coloridos num único BufferGeometry (performance). */
class MeshBuilder {
  positions: number[] = [];
  colors: number[] = [];
  uvs: number[] = [];
  indices: number[] = [];
  private vertex = 0;

  tri(a: Vec3, b: Vec3, c: Vec3, color: THREE.Color): void {
    this.positions.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.colors.push(color.r, color.g, color.b);
    this.uvs.push(a[0] * 0.3, a[2] * 0.3, b[0] * 0.3, b[2] * 0.3, c[0] * 0.3, c[2] * 0.3);
    this.indices.push(this.vertex, this.vertex + 1, this.vertex + 2);
    this.vertex += 3;
  }

  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, color: THREE.Color): void {
    // a-b-c-d em volta do quadrilátero
    this.tri(a, b, c, color);
    this.tri(a, c, d, color);
  }

  /** Caixa orientada por eixos locais (tangente/normal da fachada). */
  box(
    center: Vec3, tangent: Vec2, normal: Vec2,
    width: number, depth: number, y0: number, y1: number,
    color: THREE.Color,
  ): void {
    const corner = (tw: number, nd: number, y: number): Vec3 => [
      center[0] + tangent[0] * tw + normal[0] * nd,
      y,
      center[2] + tangent[1] * tw + normal[1] * nd,
    ];
    const hw = width / 2, hd = depth / 2;
    const f = [corner(-hw, hd, y0), corner(hw, hd, y0), corner(hw, hd, y1), corner(-hw, hd, y1)];
    const bk = [corner(hw, -hd, y0), corner(-hw, -hd, y0), corner(-hw, -hd, y1), corner(hw, -hd, y1)];
    this.quad(f[0], f[1], f[2], f[3], color);
    this.quad(bk[0], bk[1], bk[2], bk[3], color);
    this.quad(bk[1], f[0], f[3], bk[2], color);
    this.quad(f[1], bk[0], bk[3], f[2], color);
    this.quad(f[3], f[2], bk[3], bk[2], color);
  }

  build(material: THREE.Material): THREE.Mesh {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }
}

interface SurfaceTexture { map: THREE.CanvasTexture; bump: THREE.CanvasTexture }

function seededRandom(seedStart: number): () => number {
  let seed = seedStart;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function makeTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
): SurfaceTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  draw(canvas.getContext("2d")!, size);
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const bump = new THREE.CanvasTexture(canvas);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.anisotropy = 4;
  return { map, bump };
}

/**
 * Telha cerâmica: canaletas com sombreamento próprio, fiadas com
 * sombra, variação peça a peça e manchas de musgo/poeira. Quase branca
 * porque a cor real vem do vértice (multiplicação).
 */
function tileTexture(): SurfaceTexture {
  return makeTexture(512, (ctx, size) => {
    const random = seededRandom(1234);
    ctx.fillStyle = "#e8e2da";
    ctx.fillRect(0, 0, size, size);
    const cols = 8;
    const rows = 6;
    const w = size / cols;
    const h = size / rows;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const x = col * w;
        const y = row * h;
        // Canaleta: centro claro, bordas em sombra.
        const grad = ctx.createLinearGradient(x, 0, x + w, 0);
        const tone = 0.86 + random() * 0.22;
        const base = Math.floor(238 * tone);
        grad.addColorStop(0, `rgb(${base - 62},${base - 70},${base - 72})`);
        grad.addColorStop(0.42, `rgb(${base},${base - 8},${base - 16})`);
        grad.addColorStop(0.72, `rgb(${base - 18},${base - 26},${base - 30})`);
        grad.addColorStop(1, `rgb(${base - 70},${base - 78},${base - 80})`);
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, w, h);
        // Sombra da fiada de cima sobre esta.
        const shade = ctx.createLinearGradient(0, y, 0, y + h);
        shade.addColorStop(0, "rgba(52,26,14,0.5)");
        shade.addColorStop(0.22, "rgba(52,26,14,0.08)");
        shade.addColorStop(0.85, "rgba(255,246,230,0.10)");
        shade.addColorStop(1, "rgba(52,26,14,0.34)");
        ctx.fillStyle = shade;
        ctx.fillRect(x, y, w, h);
        if (random() > 0.82) { // telha trocada/escura
          ctx.fillStyle = "rgba(70,48,36,0.35)";
          ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
        }
      }
    }
    // Musgo e poeira acumulados.
    for (let i = 0; i < 26; i++) {
      const x = random() * size;
      const y = random() * size;
      const r = 14 + random() * 52;
      const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, i % 2
        ? "rgba(74,84,52,0.20)" : "rgba(96,72,50,0.18)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 5000; i++) {
      const shade = 190 + Math.floor(random() * 60);
      ctx.fillStyle = `rgba(${shade},${shade - 12},${shade - 26},0.5)`;
      ctx.fillRect(random() * size, random() * size, 2, 2);
    }
  });
}

/**
 * Reboco caiado: grão fino, manchas de umidade, escorridos verticais
 * e sujeira — sobre a cor da fachada (multiplicação), por isso claro.
 */
function stuccoTexture(): SurfaceTexture {
  return makeTexture(512, (ctx, size) => {
    const random = seededRandom(777);
    ctx.fillStyle = "#f4f1ea";
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 34; i++) {
      const x = random() * size;
      const y = random() * size;
      const r = 30 + random() * 120;
      const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, i % 3 === 0
        ? "rgba(150,138,112,0.20)"
        : i % 3 === 1 ? "rgba(120,118,104,0.16)" : "rgba(255,255,250,0.18)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Escorridos de chuva a partir de pontos altos.
    for (let i = 0; i < 22; i++) {
      const x = random() * size;
      const y = random() * size * 0.7;
      const len = 50 + random() * 170;
      const grad = ctx.createLinearGradient(0, y, 0, y + len);
      grad.addColorStop(0, "rgba(104,98,84,0.22)");
      grad.addColorStop(1, "rgba(104,98,84,0)");
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, 2.5 + random() * 5, len);
    }
    // Trincas finas.
    ctx.strokeStyle = "rgba(110,102,88,0.35)";
    ctx.lineWidth = 1;
    for (let i = 0; i < 8; i++) {
      let x = random() * size;
      let y = random() * size;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let step = 0; step < 7; step++) {
        x += (random() - 0.5) * 30;
        y += random() * 34;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    for (let i = 0; i < 14000; i++) {
      const shade = 205 + Math.floor(random() * 48);
      ctx.fillStyle = `rgba(${shade},${shade - 6},${shade - 18},0.55)`;
      ctx.fillRect(random() * size, random() * size, 2, 2);
    }
  });
}

interface Edge {
  a: Vec2; b: Vec2; length: number;
  tangent: Vec2; normal: Vec2; mid: Vec2;
}

function polygonEdges(polygon: Vec2[], centroid: Vec2): Edge[] {
  const edges: Edge[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const length = Math.hypot(dx, dz);
    if (length < 0.5) continue;
    const tangent: Vec2 = [dx / length, dz / length];
    let normal: Vec2 = [tangent[1], -tangent[0]];
    const mid: Vec2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if ((mid[0] - centroid[0]) * normal[0] + (mid[1] - centroid[1]) * normal[1] < 0) {
      normal = [-normal[0], -normal[1]];
    }
    edges.push({ a, b, length, tangent, normal, mid });
  }
  return edges;
}

/** Grade espacial dos pontos de via, para achar a fachada da rua. */
function roadGrid(roads: Road[]): Map<string, Vec2[]> {
  const grid = new Map<string, Vec2[]>();
  for (const road of roads) {
    for (const p of road.points) {
      const key = `${Math.floor(p[0] / 30)},${Math.floor(p[2] / 30)}`;
      const list = grid.get(key) ?? [];
      list.push([p[0], p[2]]);
      grid.set(key, list);
    }
  }
  return grid;
}

function distanceToRoad(grid: Map<string, Vec2[]>, x: number, z: number): number {
  let best = Infinity;
  const cx = Math.floor(x / 30), cz = Math.floor(z / 30);
  for (let i = -2; i <= 2; i++) {
    for (let j = -2; j <= 2; j++) {
      for (const [px, pz] of grid.get(`${cx + i},${cz + j}`) ?? []) {
        const d = (px - x) ** 2 + (pz - z) ** 2;
        if (d < best) best = d;
      }
    }
  }
  return Math.sqrt(best);
}

/** Quad de fachada: centro sobre a parede, deslocado para fora. */
function facadeQuad(
  builder: MeshBuilder, edge: Edge, along: number,
  y0: number, y1: number, width: number, offset: number,
  color: THREE.Color,
): void {
  const cx = edge.a[0] + edge.tangent[0] * along + edge.normal[0] * offset;
  const cz = edge.a[1] + edge.tangent[1] * along + edge.normal[1] * offset;
  const hw = width / 2;
  builder.quad(
    [cx - edge.tangent[0] * hw, y0, cz - edge.tangent[1] * hw],
    [cx + edge.tangent[0] * hw, y0, cz + edge.tangent[1] * hw],
    [cx + edge.tangent[0] * hw, y1, cz + edge.tangent[1] * hw],
    [cx - edge.tangent[0] * hw, y1, cz - edge.tangent[1] * hw],
    color,
  );
}

/** Arco (semicírculo) sobre porta/janela sineira. */
function facadeArch(
  builder: MeshBuilder, edge: Edge, along: number,
  yBase: number, radius: number, offset: number,
  color: THREE.Color,
): void {
  const cx = edge.a[0] + edge.tangent[0] * along + edge.normal[0] * offset;
  const cz = edge.a[1] + edge.tangent[1] * along + edge.normal[1] * offset;
  const steps = 5;
  for (let i = 0; i < steps; i++) {
    const a0 = (i / steps) * Math.PI;
    const a1 = ((i + 1) / steps) * Math.PI;
    builder.tri(
      [cx, yBase, cz],
      [cx + edge.tangent[0] * Math.cos(a0) * radius, yBase + Math.sin(a0) * radius,
       cz + edge.tangent[1] * Math.cos(a0) * radius],
      [cx + edge.tangent[0] * Math.cos(a1) * radius, yBase + Math.sin(a1) * radius,
       cz + edge.tangent[1] * Math.cos(a1) * radius],
      color,
    );
  }
}

export function buildBuildings(
  buildings: Building[], roads: Road[],
  heightAt: (x: number, z: number) => number = () => 0,
): THREE.Group {
  const group = new THREE.Group();
  const wallGeometries: THREE.BufferGeometry[] = [];
  const roofs = new MeshBuilder();
  const details = new MeshBuilder();
  const grid = roadGrid(roads);

  for (const building of buildings) {
    const polygon = building.polygon;
    const centroid: Vec2 = [
      polygon.reduce((s, p) => s + p[0], 0) / polygon.length,
      polygon.reduce((s, p) => s + p[1], 0) / polygon.length,
    ];
    const historic =
      Math.hypot(centroid[0] - HISTORIC_CENTER.x, centroid[1] - HISTORIC_CENTER.z) <
      HISTORIC_RADIUS;
    const church = isChurch(building);
    const base = building.base;

    // Altura: igreja mais alta; casarão de dois pavimentos no núcleo.
    const totalHeight = church
      ? Math.max(building.height, 13)
      : historic
        ? Math.max(building.height, 7.6)
        : building.height;
    const pitched = church || historic || seeded(building.id, 5) > 0.35;
    const roofHeight = pitched
      ? Math.min(church ? 4.4 : 3.0, totalHeight * (church ? 0.34 : 0.3))
      : 0.25;
    const wallHeight = totalHeight - roofHeight;
    const wallTop = base + wallHeight;

    const wallColor = church
      ? CHURCH_WHITE
      : (historic ? COLONIAL_WALLS : MODERN_WALLS)[
          Math.floor(seeded(building.id) * (historic ? COLONIAL_WALLS : MODERN_WALLS).length)
        ];
    const roofColor = ROOFS[Math.floor(seeded(building.id, 9) * ROOFS.length)];
    const trim = church ? CHURCH_YELLOW : WHITE;
    const shutter = SHUTTERS[Math.floor(seeded(building.id, 3) * SHUTTERS.length)];
    // Vidro escuro com reflexo do céu, não veneziana chapada.
    const glass = shutter.clone().lerp(new THREE.Color(0x1d2b33), 0.62);

    // Paredes: extrusão da planta real.
    const shape = new THREE.Shape();
    polygon.forEach(([x, z], index) => {
      if (index === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    });
    shape.closePath();
    // Fundação: a parede desce até abaixo do terreno mais baixo da
    // planta. Antes descia só 1 m a partir da base (centro) e 225
    // prédios em ladeira flutuavam >0,5 m na borda de baixo. O
    // perímetro é amostrado a cada ≤2 m (vértice + ponto médio
    // perdia a queda no meio de paredes longas) e o teto antigo de
    // base-7 virou base-12: em ladeira forte ele ainda deixava a
    // fundação suspensa sobre o terreno de baixo.
    let terrainMin = Math.min(base, heightAt(centroid[0], centroid[1]));
    for (let i = 0; i < polygon.length; i++) {
      const p = polygon[i];
      const q = polygon[(i + 1) % polygon.length];
      const edgeLength = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const steps = Math.max(1, Math.ceil(edgeLength / 2));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        terrainMin = Math.min(
          terrainMin,
          heightAt(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t),
        );
      }
    }
    const bottom = Math.max(base - 12, Math.min(base - 1, terrainMin - 0.45));
    try {
      const geometry = new THREE.ExtrudeGeometry(shape, {
        depth: wallTop - bottom, bevelEnabled: false,
      });
      geometry.rotateX(-Math.PI / 2);
      geometry.translate(0, bottom, 0);
      const count = geometry.attributes.position.count;
      const colors = new Float32Array(count * 3);
      const posAttr = geometry.attributes.position;
      for (let i = 0; i < count; i++) {
        // Oclusão de contato: escurece perto do chão (sujeira/sombra
        // acumulada na base), sem custo de geometria.
        const y = posAttr.getY(i);
        const t = THREE.MathUtils.clamp((y - (base - 0.4)) / 2.2, 0, 1);
        const f = 0.7 + 0.3 * t;
        colors.set([wallColor.r * f, wallColor.g * f, wallColor.b * f], i * 3);
      }
      geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      wallGeometries.push(geometry);
    } catch {
      continue;
    }

    const edges = polygonEdges(polygon, centroid);
    if (!edges.length) continue;
    // Fachada principal = parede mais perto de uma rua (desempate: a maior).
    const front = church
      ? // Fachada da igreja é a parede voltada para a rua/praça,
        // não a lateral longa do convento. Igrejas principais têm a
        // direção real da fachada registrada em CHURCH_FRONT.
        [...edges]
          .filter((e) => e.length >= 7)
          .sort((e1, e2) => {
            const dir = CHURCH_FRONT[building.id];
            if (dir) {
              const score = (e: Edge) =>
                -(e.normal[0] * dir[0] + e.normal[1] * dir[1]) * 40 +
                Math.abs(e.length - 26) * 0.4;
              return score(e1) - score(e2);
            }
            return (
              distanceToRoad(grid, e1.mid[0], e1.mid[1]) + e1.length * 0.9 -
              (distanceToRoad(grid, e2.mid[0], e2.mid[1]) + e2.length * 0.9)
            );
          })[0] ?? edges[0]
      : [...edges].sort((e1, e2) => {
          const d = distanceToRoad(grid, e1.mid[0], e1.mid[1]) -
            distanceToRoad(grid, e2.mid[0], e2.mid[1]);
          return Math.abs(d) > 2 ? d : e2.length - e1.length;
        })[0];

    // Telhado inclinado (quatro águas) sobre a planta, com beiral.
    if (pitched) {
      // Eixo principal pela maior aresta: cumeeira ao longo dele.
      const longest = [...edges].sort((a, b) => b.length - a.length)[0];
      const axis = longest.tangent;
      const proj = polygon.map(
        (p) => (p[0] - centroid[0]) * axis[0] + (p[1] - centroid[1]) * axis[1],
      );
      const halfLen = (Math.max(...proj) - Math.min(...proj)) / 2;
      const perp: Vec2 = [-axis[1], axis[0]];
      const projPerp = polygon.map(
        (p) => (p[0] - centroid[0]) * perp[0] + (p[1] - centroid[1]) * perp[1],
      );
      const halfWid = (Math.max(...projPerp) - Math.min(...projPerp)) / 2;
      const ridgeHalf = Math.max(0, halfLen - halfWid * 0.85);
      const ridgeA: Vec3 = [
        centroid[0] - axis[0] * ridgeHalf, wallTop + roofHeight,
        centroid[1] - axis[1] * ridgeHalf,
      ];
      const ridgeB: Vec3 = [
        centroid[0] + axis[0] * ridgeHalf, wallTop + roofHeight,
        centroid[1] + axis[1] * ridgeHalf,
      ];
      const eave = polygon.map((p): Vec3 => {
        const dx = p[0] - centroid[0], dz = p[1] - centroid[1];
        const d = Math.hypot(dx, dz) || 1;
        const grow = Math.min(0.45, d * 0.05);
        return [p[0] + (dx / d) * grow, wallTop + 0.05, p[1] + (dz / d) * grow];
      });
      const underRoof = roofColor.clone().multiplyScalar(0.72);
      for (let i = 1; i < eave.length - 1; i++) {
        roofs.tri(eave[0], eave[i], eave[i + 1], underRoof);
      }
      for (let i = 0; i < eave.length; i++) {
        const a = eave[i], b = eave[(i + 1) % eave.length];
        // Ponto da cumeeira mais próximo do meio da aresta do beiral.
        const midProj = ((a[0] + b[0]) / 2 - centroid[0]) * axis[0] +
          ((a[2] + b[2]) / 2 - centroid[1]) * axis[1];
        const t = ridgeHalf === 0 ? 0.5
          : THREE.MathUtils.clamp((midProj + ridgeHalf) / (2 * ridgeHalf), 0, 1);
        const ridge: Vec3 = [
          ridgeA[0] + (ridgeB[0] - ridgeA[0]) * t,
          ridgeA[1],
          ridgeA[2] + (ridgeB[2] - ridgeA[2]) * t,
        ];
        roofs.tri(a, b, ridge, roofColor);
      }
    } else {
      // Telhado plano: laje na cor de telha desbotada.
      const flat = roofColor.clone().lerp(new THREE.Color(0xcfc4b0), 0.55);
      for (let i = 1; i < polygon.length - 1; i++) {
        roofs.tri(
          [polygon[0][0], wallTop + 0.05, polygon[0][1]],
          [polygon[i][0], wallTop + 0.05, polygon[i][1]],
          [polygon[i + 1][0], wallTop + 0.05, polygon[i + 1][1]],
          flat,
        );
      }
    }

    // Cornija e rodapé em todas as paredes.
    for (const edge of edges) {
      facadeQuad(details, edge, edge.length / 2, wallTop - 0.5, wallTop - 0.06,
        edge.length, 0.09, trim);
      // Saia de fundação em pedra aparente, do terreno até ~0,55 m:
      // assenta o prédio na ladeira e marca o contato com a calçada.
      facadeQuad(details, edge, edge.length / 2, bottom - 0.05, base + 0.55,
        edge.length, 0.06, PLINTH);
    }

    if (church) {
      for (const edge of edges) {
        if (edge === front || edge.length < 11) continue;
        const slots = Math.floor(edge.length / 6.5);
        for (let i = 0; i < slots; i++) {
          const along = ((i + 0.5) / slots) * edge.length;
          facadeQuad(details, edge, along, base + 4.4, base + 6.6, 1.15, 0.09, CHURCH_YELLOW);
          facadeArch(details, edge, along, base + 6.6, 0.575, 0.09, CHURCH_YELLOW);
          facadeQuad(details, edge, along, base + 4.5, base + 6.55, 0.9, 0.13, DARK);
          facadeArch(details, edge, along, base + 6.55, 0.45, 0.13, DARK);
        }
      }
      buildChurchDetails(details, roofs, building, front, base, wallTop, roofHeight);
      continue;
    }

    // Portas e janelas.
    const floors = Math.max(1, Math.round(wallHeight / 3.1));
    for (const edge of edges) {
      if (edge.length < 3.2) continue;
      const isFront = edge === front;
      // Detalhe completo no núcleo histórico; no entorno, só a fachada
      // da rua ganha portas/janelas (performance no celular).
      if (!historic && !isFront) continue;
      const slots = Math.max(
        1, Math.floor((edge.length - 1.6) / (historic ? 2.9 : 3.6)),
      );
      for (let s = 0; s < slots; s++) {
        const along = ((s + 0.5) / slots) * edge.length;
        const centerSlot = Math.abs(along - edge.length / 2) < 1.5;
        for (let floor = 0; floor < floors; floor++) {
          const floorBase = base + floor * (wallHeight / floors);
          if (floor === 0 && isFront && centerSlot) {
            // Porta principal em arco, cor contrastante.
            facadeQuad(details, edge, along, base + 0.02, base + 2.35, 1.55, 0.08, WHITE);
            facadeArch(details, edge, along, base + 2.35, 0.775, 0.08, WHITE);
            facadeQuad(details, edge, along, base + 0.02, base + 2.3, 1.28, 0.12, shutter);
            facadeArch(details, edge, along, base + 2.3, 0.64, 0.12, shutter);
          } else {
            const wy0 = floorBase + (floor === 0 ? 1.05 : 0.85);
            const wy1 = Math.min(wy0 + 1.65, wallTop - 0.75);
            if (wy1 - wy0 < 0.7) continue;
            facadeQuad(details, edge, along, wy0 - 0.09, wy1 + 0.09, 1.18, 0.07, WHITE);
            facadeArch(details, edge, along, wy1 + 0.09, 0.59, 0.07, WHITE);
            facadeQuad(details, edge, along, wy0, wy1, 0.96, 0.11, glass);
            facadeArch(details, edge, along, wy1, 0.48, 0.11, glass);
            // Divisória central da veneziana + peitoril.
            facadeQuad(details, edge, along, wy0, wy1, 0.07, 0.13, WHITE);
            facadeQuad(details, edge, along, wy0 - 0.22, wy0 - 0.09, 1.34, 0.16, WHITE);
          }
        }
      }
    }
  }

  if (wallGeometries.length) {
    const stucco = stuccoTexture();
    stucco.map.repeat.set(0.12, 0.12);
    stucco.bump.repeat.set(0.12, 0.12);
    const walls = new THREE.Mesh(
      mergeGeometries(wallGeometries, false)!,
      new THREE.MeshStandardMaterial({
        vertexColors: true, roughness: 0.95,
        map: stucco.map, bumpMap: stucco.bump, bumpScale: 0.35,
      }),
    );
    walls.castShadow = true;
    walls.receiveShadow = true;
    group.add(walls);
  }
  const tile = tileTexture();
  group.add(roofs.build(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.96,
    map: tile.map, bumpMap: tile.bump, bumpScale: 0.5,
    side: THREE.DoubleSide,
  })));
  group.add(details.build(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.85, side: THREE.DoubleSide,
  })));
  return group;
}

/** Torres sineiras, portas em arco, óculo e cruzes da igreja. */
function buildChurchDetails(
  details: MeshBuilder, roofs: MeshBuilder,
  building: Building, front: Edge,
  base: number, wallTop: number, roofHeight: number,
): void {
  const mid = front.length / 2;
  // Três portas em arco na fachada.
  const doorSpread = Math.min(front.length / 4, 6.5);
  const doorOffsets = front.length > 13 ? [-doorSpread, 0, doorSpread] : [0];
  for (const offset of doorOffsets) {
    const along = mid + offset;
    facadeQuad(details, front, along, base, base + 3.4, 2.0, 0.09, CHURCH_YELLOW);
    facadeArch(details, front, along, base + 3.4, 1.0, 0.09, CHURCH_YELLOW);
    facadeQuad(details, front, along, base, base + 3.3, 1.65, 0.14,
      new THREE.Color(0x5a3421));
    facadeArch(details, front, along, base + 3.3, 0.825, 0.14,
      new THREE.Color(0x5a3421));
  }
  // Óculo redondo acima da porta central.
  const ocY = Math.min(wallTop - 1.6, base + 7.2);
  for (const [radius, color, offset] of [
    [1.05, CHURCH_YELLOW, 0.1], [0.8, DARK, 0.14],
  ] as const) {
    const cx = front.a[0] + front.tangent[0] * mid + front.normal[0] * offset;
    const cz = front.a[1] + front.tangent[1] * mid + front.normal[1] * offset;
    for (let i = 0; i < 14; i++) {
      const a0 = (i / 14) * Math.PI * 2;
      const a1 = ((i + 1) / 14) * Math.PI * 2;
      details.tri(
        [cx, ocY, cz],
        [cx + front.tangent[0] * Math.cos(a0) * radius, ocY + Math.sin(a0) * radius,
         cz + front.tangent[1] * Math.cos(a0) * radius],
        [cx + front.tangent[0] * Math.cos(a1) * radius, ocY + Math.sin(a1) * radius,
         cz + front.tangent[1] * Math.cos(a1) * radius],
        color,
      );
    }
  }
  // Janelas altas nas laterais da fachada.
  for (const offset of [-front.length * 0.38, front.length * 0.38]) {
    if (Math.abs(offset) < 3) continue;
    facadeQuad(details, front, mid + offset, base + 4.6, base + 6.8, 1.15, 0.09, CHURCH_YELLOW);
    facadeArch(details, front, mid + offset, base + 6.8, 0.575, 0.09, CHURCH_YELLOW);
    facadeQuad(details, front, mid + offset, base + 4.7, base + 6.75, 0.9, 0.13, DARK);
    facadeArch(details, front, mid + offset, base + 6.75, 0.45, 0.13, DARK);
  }

  // Torres: duas quando a fachada é larga (Sé, Carmo), uma nas capelas.
  const towerTop = wallTop + 7.5;
  const towerHalf = Math.min(front.length / 2 - 2.1, 11);
  const towerPositions = front.length > 12
    ? [mid - towerHalf, mid + towerHalf]
    : [2.1];
  for (const along of towerPositions) {
    // Centro a 1,95 m para dentro: a torre tem 3,9 m de profundidade,
    // então a face da frente fica rente ao plano da fachada (antes o
    // centro a -0,6 m deixava a torre 1,35 m saliente da parede, como
    // uma caixa colada na frente da igreja). As faixas amarelas
    // (4,08 m) e a abertura do sino (+2,0 m) continuam levemente
    // salientes, como moldura.
    const cx = front.a[0] + front.tangent[0] * along - front.normal[0] * 1.95;
    const cz = front.a[1] + front.tangent[1] * along - front.normal[1] * 1.95;
    const center: Vec3 = [cx, 0, cz];
    details.box(center, front.tangent, front.normal, 3.9, 3.9, base - 0.5, towerTop, CHURCH_WHITE);
    // Faixas amarelas da torre.
    for (const y of [base + 4.2, wallTop - 0.4, towerTop - 0.55]) {
      details.box(center, front.tangent, front.normal, 4.08, 4.08, y, y + 0.42, CHURCH_YELLOW);
    }
    // Abertura do sino em arco, na frente da torre.
    const bellEdge: Edge = {
      a: [cx - front.tangent[0] * 1.95, cz - front.tangent[1] * 1.95],
      b: [cx + front.tangent[0] * 1.95, cz + front.tangent[1] * 1.95],
      length: 3.9, tangent: front.tangent, normal: front.normal,
      mid: [cx, cz],
    };
    facadeQuad(details, bellEdge, 1.95, towerTop - 3.1, towerTop - 1.15, 1.5, 2.0, CHURCH_YELLOW);
    facadeArch(details, bellEdge, 1.95, towerTop - 1.15, 0.75, 2.0, CHURCH_YELLOW);
    facadeQuad(details, bellEdge, 1.95, towerTop - 3.0, towerTop - 1.2, 1.18, 2.05, DARK);
    facadeArch(details, bellEdge, 1.95, towerTop - 1.2, 0.59, 2.05, DARK);
    // Sino.
    details.box(
      [cx + front.normal[0] * 2.02, 0, cz + front.normal[1] * 2.02],
      front.tangent, front.normal, 0.72, 0.18,
      towerTop - 2.15, towerTop - 1.35, new THREE.Color(0x8a6d2f),
    );
    // Cobertura piramidal da torre + cruz.
    const hw = 2.25;
    const corners: Vec3[] = [
      [cx - front.tangent[0] * hw + front.normal[0] * hw, towerTop,
       cz - front.tangent[1] * hw + front.normal[1] * hw],
      [cx + front.tangent[0] * hw + front.normal[0] * hw, towerTop,
       cz + front.tangent[1] * hw + front.normal[1] * hw],
      [cx + front.tangent[0] * hw - front.normal[0] * hw, towerTop,
       cz + front.tangent[1] * hw - front.normal[1] * hw],
      [cx - front.tangent[0] * hw - front.normal[0] * hw, towerTop,
       cz - front.tangent[1] * hw - front.normal[1] * hw],
    ];
    const apex: Vec3 = [cx, towerTop + 3.1, cz];
    const capColor = ROOFS[Math.floor(seeded(building.id, 9) * ROOFS.length)];
    for (let i = 0; i < 4; i++) {
      roofs.tri(corners[i], corners[(i + 1) % 4], apex, capColor);
    }
    addCross(details, [cx, towerTop + 3.1, cz], front, 1.5);
  }

  // Cruz no frontão, sobre a porta central.
  const crossX = front.a[0] + front.tangent[0] * mid + front.normal[0] * 0.4;
  const crossZ = front.a[1] + front.tangent[1] * mid + front.normal[1] * 0.4;
  addCross(details, [crossX, wallTop + roofHeight * 0.55, crossZ], front, 1.9);
}

function addCross(
  details: MeshBuilder, at: Vec3, front: Edge, size: number,
): void {
  const color = new THREE.Color(0xf3ead2);
  details.box(at, front.tangent, front.normal, 0.16, 0.16, at[1], at[1] + size, color);
  details.box(at, front.tangent, front.normal, size * 0.62, 0.16,
    at[1] + size * 0.58, at[1] + size * 0.58 + 0.16, color);
}
