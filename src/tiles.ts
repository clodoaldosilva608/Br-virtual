import * as THREE from "three";

/**
 * Fase 4.0 — infra de tiles no mundo atual (sem mapa novo).
 *
 * Os builders (prédios, ruas, áreas, vegetação, postes) emitem
 * geometria fundida do mundo inteiro: poucos draw calls, mas tudo
 * sempre desenhado, mesmo atrás do jogador a 1 km. Aqui cada malha
 * fundida é fatiada por tile espacial de 256 m (triângulo vai para o
 * tile do seu centroide; instância vai para o tile da sua posição),
 * compartilhando material e atributos — nenhum vértice muda de lugar,
 * colisão/interior/busca não dependem disto.
 *
 * LOD por distância do foco (avatar/carro ou alvo da vista aérea):
 *  - camada "base" (terreno, áreas, ruas, paredes, telhados):
 *    visível até BASE_RADIUS — é o que forma o skyline e a vista
 *    aérea do mapa inteiro;
 *  - camada "detail" (detalhes de fachada, vidro, esquadrias,
 *    vegetação, postes/fios): visível até DETAIL_RADIUS — some
 *    longe, onde já era sub-pixel e só custava draw call/triângulo.
 * Na vista aérea afastada (mapa inteiro) tudo da base aparece e o
 * detalhe só volta ao aproximar — o mapa nunca fica com buraco.
 *
 * O manifesto (id, bbox, centro, contagens por tile) é a estrutura
 * que a Etapa 4 vai usar para streaming de verdade: hoje os tiles
 * nascem em runtime do mundo único; quando as folhas PE3D de
 * Paulista/Recife chegarem, cada tile vira arquivo próprio carregado
 * por distância, com o mesmo id/bbox. Ver docs/FASE-4-0-TILES.md.
 */

export const TILE_SIZE = 256;
export const DETAIL_RADIUS = 420;
export const MID_RADIUS = 1050;
export const BASE_RADIUS = 2600;

export type TileLayer = "base" | "mid" | "detail";

export interface TileInfo {
  id: string;
  tx: number;
  tz: number;
  /** Bbox do tile em metros locais [minX, minZ, maxX, maxZ]. */
  bbox: [number, number, number, number];
  center: [number, number];
  objects: number;
  triangles: number;
}

interface TileBucket {
  info: TileInfo;
  base: THREE.Object3D[];
  mid: THREE.Object3D[];
  detail: THREE.Object3D[];
  /** Mar/céu: nunca some por distância (plano gigante de fundo). */
  always?: boolean;
}

const tileKey = (x: number, z: number): string =>
  `${Math.floor(x / TILE_SIZE)},${Math.floor(z / TILE_SIZE)}`;

/**
 * Fatia uma geometria por tile do centroide SEM copiar vértices:
 * cada tile compartilha os atributos originais e ganha só um índice
 * próprio. Fatiar copiando atributo (não-indexado) triplicava a
 * memória e travava a abertura no celular — aqui o custo é um
 * índice de 32 bits por triângulo e nada mais.
 */
function splitGeometryByTile(
  geometry: THREE.BufferGeometry,
): Map<string, THREE.BufferGeometry> {
  const position = geometry.attributes.position;
  const index = geometry.index;
  const triCount = Math.floor((index ? index.count : position.count) / 3);
  const buckets = new Map<string, number[]>();
  const vertexAt = (i: number): number => (index ? index.getX(i) : i);
  for (let tri = 0; tri < triCount; tri++) {
    let cx = 0;
    let cz = 0;
    for (let k = 0; k < 3; k++) {
      const v = vertexAt(tri * 3 + k);
      cx += position.getX(v);
      cz += position.getZ(v);
    }
    const key = tileKey(cx / 3, cz / 3);
    const list = buckets.get(key) ?? [];
    list.push(
      vertexAt(tri * 3), vertexAt(tri * 3 + 1), vertexAt(tri * 3 + 2),
    );
    buckets.set(key, list);
  }
  const result = new Map<string, THREE.BufferGeometry>();
  for (const [key, indices] of buckets) {
    const geo = new THREE.BufferGeometry();
    for (const name of Object.keys(geometry.attributes)) {
      geo.setAttribute(name, geometry.attributes[name]);
    }
    geo.setIndex(indices);
    setTileBounds(geo, key);
    result.set(key, geo);
  }
  return result;
}

/** Fatia segmentos de linha (fios) por tile do ponto médio. */
function splitLinesByTile(
  geometry: THREE.BufferGeometry,
): Map<string, THREE.BufferGeometry> {
  const position = geometry.attributes.position;
  const segCount = Math.floor(position.count / 2);
  const buckets = new Map<string, number[]>();
  for (let seg = 0; seg < segCount; seg++) {
    const mx = (position.getX(seg * 2) + position.getX(seg * 2 + 1)) / 2;
    const mz = (position.getZ(seg * 2) + position.getZ(seg * 2 + 1)) / 2;
    const key = tileKey(mx, mz);
    const list = buckets.get(key) ?? [];
    list.push(seg * 2, seg * 2 + 1);
    buckets.set(key, list);
  }
  const result = new Map<string, THREE.BufferGeometry>();
  for (const [key, indices] of buckets) {
    const geo = new THREE.BufferGeometry();
    for (const name of Object.keys(geometry.attributes)) {
      geo.setAttribute(name, geometry.attributes[name]);
    }
    geo.setIndex(indices);
    setTileBounds(geo, key);
    result.set(key, geo);
  }
  return result;
}

/**
 * Esfera de culling aproximada pelo tile (centro + diagonal/2 +
 * margem vertical): conservadora o bastante para nunca cortar
 * geometria visível, sem varrer vértice nenhum.
 */
function setTileBounds(geo: THREE.BufferGeometry, key: string): void {
  const [tx, tz] = key.split(",").map(Number);
  geo.boundingSphere = new THREE.Sphere(
    new THREE.Vector3((tx + 0.5) * TILE_SIZE, 30, (tz + 0.5) * TILE_SIZE),
    TILE_SIZE * 0.78 + 60,
  );
  geo.boundingBox = new THREE.Box3(
    new THREE.Vector3(tx * TILE_SIZE, -20, tz * TILE_SIZE),
    new THREE.Vector3((tx + 1) * TILE_SIZE, 120, (tz + 1) * TILE_SIZE),
  );
}

export interface TileRadii {
  base: number;
  mid: number;
  detail: number;
}

export class TileWorld {
  readonly group = new THREE.Group();
  private radii: TileRadii;

  constructor(radii: TileRadii = {
    base: BASE_RADIUS, mid: MID_RADIUS, detail: DETAIL_RADIUS,
  }) {
    this.radii = radii;
  }
  private readonly buckets = new Map<string, TileBucket>();
  private lastFocus = new THREE.Vector3(Infinity, 0, Infinity);
  private lastAerialDist = -1;
  /** Contagens da última atualização de visibilidade (debug ?tiles=1). */
  visibleTiles = 0;
  visibleObjects = 0;
  totalObjects = 0;

  private bucket(key: string): TileBucket {
    let bucket = this.buckets.get(key);
    if (!bucket) {
      const [tx, tz] = key.split(",").map(Number);
      bucket = {
        info: {
          id: `tile_${tx}_${tz}`,
          tx,
          tz,
          bbox: [
            tx * TILE_SIZE, tz * TILE_SIZE,
            (tx + 1) * TILE_SIZE, (tz + 1) * TILE_SIZE,
          ],
          center: [(tx + 0.5) * TILE_SIZE, (tz + 0.5) * TILE_SIZE],
          objects: 0,
          triangles: 0,
        },
        base: [],
        mid: [],
        detail: [],
      };
      this.buckets.set(key, bucket);
    }
    return bucket;
  }

  private register(
    key: string, object: THREE.Object3D, layer: TileLayer, triangles: number,
  ): void {
    const bucket = this.bucket(key);
    bucket[layer].push(object);
    bucket.info.objects += 1;
    bucket.info.triangles += triangles;
    this.totalObjects += 1;
    this.group.add(object);
  }

  /**
   * Recebe um grupo/malha de builder e fatia em tiles. `layerOf`
   * decide base x detail por objeto-fonte (ex.: paredes=base,
   * detalhes de fachada=detail). Objetos que não dá para fatiar
   * (shader do mar, grupos aninhados) entram inteiros na camada
   * indicada por `layerOf` — declare via nome quando importar.
   */
  add(
    source: THREE.Object3D,
    layerOf: (object: THREE.Object3D) => TileLayer,
  ): void {
    source.updateMatrixWorld(true);
    const leaves: THREE.Object3D[] = [];
    source.traverse((obj) => {
      if (
        obj instanceof THREE.Mesh ||
        obj instanceof THREE.LineSegments ||
        obj instanceof THREE.Line
      ) {
        leaves.push(obj);
      }
    });
    for (const leaf of leaves) {
      const layer = layerOf(leaf);
      if (leaf instanceof THREE.InstancedMesh) {
        this.addInstanced(leaf, layer);
      } else if (leaf instanceof THREE.LineSegments) {
        for (const [key, geo] of splitLinesByTile(leaf.geometry)) {
          const lines = new THREE.LineSegments(geo, leaf.material);
          lines.name = leaf.name;
          this.register(key, lines, layer, 0);
        }
      } else if (leaf instanceof THREE.Mesh) {
        // Shader/material especial (mar): não fatiar.
        const material = leaf.material as THREE.Material;
        if ((material as THREE.ShaderMaterial).isShaderMaterial) {
          // Refino 3: o clone ja nasce com posicao/rotacao da
          // folha; applyMatrix4(matrixWorld) aplicava a
          // transformacao DUAS vezes e jogava o plano do mar para
          // fora do lugar — o oceano nao renderizava e a vista
          // aerea mostrava o terreno cor de areia no lugar do mar
          // (screenshot do dono, 24/12/2026). O certo e adotar a
          // matriz de mundo como a transformacao local do clone.
          const clone = leaf.clone();
          clone.matrix.copy(leaf.matrixWorld);
          clone.matrix.decompose(
            clone.position, clone.quaternion, clone.scale,
          );
          this.register("always", clone, "base", 2);
          this.bucket("always").always = true;
          continue;
        }
        // Builders nascem em coordenadas do mundo (matriz identidade):
        // fatiar direto, sem clonar atributos. Só clona se houver
        // transformação real no objeto-fonte.
        const isIdentity = leaf.matrixWorld.equals(new THREE.Matrix4());
        const world = isIdentity
          ? leaf.geometry
          : leaf.geometry.clone().applyMatrix4(leaf.matrixWorld);
        for (const [key, geo] of splitGeometryByTile(world)) {
          const mesh = new THREE.Mesh(geo, leaf.material);
          mesh.name = leaf.name;
          mesh.castShadow = leaf.castShadow;
          mesh.receiveShadow = leaf.receiveShadow;
          const tris = Math.floor(
            (geo.index ? geo.index.count : geo.attributes.position.count) / 3,
          );
          this.register(key, mesh, layer, tris);
        }
        if (!isIdentity) world.dispose();
      }
    }
  }

  private addInstanced(mesh: THREE.InstancedMesh, layer: TileLayer): void {
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const byTile = new Map<string, number[]>();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      position.setFromMatrixPosition(matrix);
      // Instâncias do mundo já nascem em coordenadas locais do grupo
      // (builders não deslocam o grupo); matrixWorld é identidade aqui.
      const key = tileKey(position.x, position.z);
      const list = byTile.get(key) ?? [];
      list.push(i);
      byTile.set(key, list);
    }
    const color = new THREE.Color();
    for (const [key, indices] of byTile) {
      const part = new THREE.InstancedMesh(
        mesh.geometry, mesh.material, indices.length,
      );
      part.name = mesh.name;
      part.castShadow = mesh.castShadow;
      part.receiveShadow = mesh.receiveShadow;
      indices.forEach((sourceIndex, i) => {
        mesh.getMatrixAt(sourceIndex, matrix);
        part.setMatrixAt(i, matrix);
        if (mesh.instanceColor) {
          mesh.getColorAt(sourceIndex, color);
          part.setColorAt(i, color);
        }
      });
      part.instanceMatrix.needsUpdate = true;
      if (part.instanceColor) part.instanceColor.needsUpdate = true;
      const geo = mesh.geometry;
      const trisPerInstance = Math.floor(
        (geo.index ? geo.index.count : geo.attributes.position.count) / 3,
      );
      this.register(key, part, layer, trisPerInstance * indices.length);
    }
  }

  /**
   * Registra objetos já construídos para UM tile, sem fatiar
   * (streaming de prédios: o tile nasce impostor ou completo e é
   * trocado conforme o foco anda — ver src/building-stream.ts).
   */
  addDirect(
    tx: number, tz: number,
    entries: { object: THREE.Object3D; layer: TileLayer }[],
  ): void {
    const key = `${tx},${tz}`;
    for (const { object, layer } of entries) {
      const mesh = object as THREE.Mesh;
      const geo = mesh.geometry as THREE.BufferGeometry | undefined;
      const tris = geo
        ? Math.floor((geo.index ? geo.index.count : geo.attributes.position.count) / 3)
        : 0;
      this.register(key, object, layer, tris);
    }
    this.refresh();
  }

  /**
   * Remove objetos registrados e dispõe a geometria (e o material,
   * salvo material compartilhado marcado em userData.sharedMaterial).
   * É o que devolve a memória quando um tile completo volta a
   * impostor ao ficar longe do jogador.
   */
  removeObjects(objects: THREE.Object3D[]): void {
    if (!objects.length) return;
    const drop = new Set(objects);
    for (const bucket of this.buckets.values()) {
      for (const layer of ["base", "mid", "detail"] as TileLayer[]) {
        const kept: THREE.Object3D[] = [];
        for (const obj of bucket[layer]) {
          if (drop.has(obj)) {
            bucket.info.objects -= 1;
            this.totalObjects -= 1;
            const geo = (obj as THREE.Mesh).geometry as
              THREE.BufferGeometry | undefined;
            if (geo) {
              bucket.info.triangles -= Math.floor(
                (geo.index ? geo.index.count : geo.attributes.position.count) / 3,
              );
            }
          } else {
            kept.push(obj);
          }
        }
        bucket[layer] = kept;
      }
    }
    for (const object of objects) {
      this.group.remove(object);
      const mesh = object as THREE.Mesh;
      mesh.geometry?.dispose();
      if (!object.userData.sharedMaterial) {
        const material = mesh.material as THREE.Material | THREE.Material[];
        if (Array.isArray(material)) material.forEach((m) => m.dispose());
        else material?.dispose();
      }
    }
    this.refresh();
  }

  /** Refino 7: qualidade manual/automatica encurta ou devolve LOD. */
  setRadii(radii: TileRadii): void {
    this.radii = radii;
    this.refresh();
  }

  get currentRadii(): TileRadii {
    return { ...this.radii };
  }

  /** Força reaplicar visibilidade no próximo update (streaming). */
  refresh(): void {
    this.lastFocus.set(Infinity, 0, Infinity);
    this.lastAerialDist = -1;
  }

  /** Manifesto de tiles (estrutura do streaming futuro). */
  manifest(): TileInfo[] {
    return [...this.buckets.values()]
      .filter((bucket) => !bucket.always)
      .map((bucket) => bucket.info)
      .sort((a, b) => a.tz - b.tz || a.tx - b.tx);
  }

  /**
   * Atualiza visibilidade por distância. `aerialDist` é a distância
   * câmera→alvo na vista aérea (0 fora dela): afastado, só a base
   * aparece (mapa inteiro legível, sem detalhe sub-pixel); perto do
   * chão, detalhe volta no raio do foco. Chamar a cada frame é
   * barato: só reaplica quando o foco anda >24 m ou o zoom muda.
   */
  update(focus: THREE.Vector3, aerialDist = 0): void {
    const moved = focus.distanceToSquared(this.lastFocus) > 24 * 24;
    const zoomChanged = Math.abs(aerialDist - this.lastAerialDist) > 60;
    if (!moved && !zoomChanged && this.lastAerialDist >= 0) return;
    this.lastFocus.copy(focus);
    this.lastAerialDist = aerialDist;
    // Na vista aérea o foco é o centro do enquadramento: detalhe
    // aparece quando o zoom está perto do chão (distância curta).
    const detailRadius = aerialDist > 0
      ? Math.max(300, Math.min(this.radii.detail, aerialDist * 1.15))
      : this.radii.detail;
    const midRadius = aerialDist > 0
      ? Math.max(this.radii.mid, aerialDist * 1.6)
      : this.radii.mid;
    const baseRadius = aerialDist > 0
      ? Math.max(this.radii.base, aerialDist * 2.4)
      : this.radii.base;
    this.visibleTiles = 0;
    this.visibleObjects = 0;
    for (const bucket of this.buckets.values()) {
      const [cx, cz] = bucket.info.center;
      // Distância ao tile (não ao centro): tile vizinho não some.
      const dx = Math.max(bucket.info.bbox[0] - focus.x, 0, focus.x - bucket.info.bbox[2]);
      const dz = Math.max(bucket.info.bbox[1] - focus.z, 0, focus.z - bucket.info.bbox[3]);
      const dist = Math.hypot(dx, dz);
      void cx; void cz;
      const showBase = bucket.always === true || dist <= baseRadius;
      const showDetail = dist <= detailRadius;
      const showMid = dist <= midRadius;
      if (showBase) this.visibleTiles += 1;
      for (const obj of bucket.base) {
        obj.visible = showBase;
        if (showBase) this.visibleObjects += 1;
      }
      for (const obj of bucket.mid) {
        obj.visible = showMid;
        if (showMid) this.visibleObjects += 1;
      }
      for (const obj of bucket.detail) {
        obj.visible = showDetail;
        if (showDetail) this.visibleObjects += 1;
      }
    }
  }
}
