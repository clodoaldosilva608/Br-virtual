import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  buildBuildings, buildBuildingVolumes, createRoadGrid,
  type Building, type Road, type RoadGrid,
} from "./buildings";
import { TILE_SIZE, type TileWorld } from "./tiles";
import type { StaticCollider } from "./physics";
import { streamTaskScore, type SceneKind } from "./scene-budget";

/**
 * Streaming de edificações por tile de 256 m (correção da trava no
 * A56 — ver docs/PERF-FIX-A56.md).
 *
 * Antes: os 30.504 prédios eram construídos de uma vez, síncrono,
 * antes do primeiro frame (5,69M triângulos / ~769 MB de atributos /
 * heap de 2,7 GB medidos no headless — a aba do Samsung Internet
 * morria). Agora nenhuma edificação some, mas só o entorno do
 * jogador nasce com o build completo (paredes texturizadas, telhado
 * de quatro águas, fachada detalhada):
 *
 *  - tile perto do foco  -> build completo, em lotes pequenos;
 *  - tile longe          -> volume simplificado (impostor): planta,
 *    altura e cores reais, ~30 triângulos por prédio, 1 draw call
 *    por tile — é o que forma o skyline e a vista aérea inteira;
 *  - o foco anda         -> tiles que entram no raio sobem para
 *    completo e os que ficam longe descem para impostor, com
 *    dispose da geometria completa (memória devolvida);
 *  - tudo em fatias de poucos ms por frame, priorizado por
 *    distância ao foco, para nunca travar a thread principal.
 */

export interface BuildingStreamOptions {
  /** Raio (m) do build completo ao redor do foco. */
  fullRadius: number;
  /** Acima disto o tile completo volta a impostor (histerese). */
  downgradeRadius: number;
  /** Prédios por lote no build completo (fatia de trabalho). */
  batchSize?: number;
  /** Refino 14: colisores sólidos (muro/portão) de cada lote. */
  onColliders?: (colliders: StaticCollider[]) => void;
  /** Refino 16: contadores P3/P4 de cada lote construído. */
  /** Refino 28: objetos recém-construídos p/ registrar material molhado. */
  onBuiltObjects?: (objects: THREE.Object3D[]) => void;
  onRefino16?: (stats: {
    casa: number; conjunto: number; torre: number;
    tris: number; colliders: number;
  }) => void;
}

type TileState = "pending" | "impostor" | "full";

interface StreamTile {
  tx: number;
  tz: number;
  centerX: number;
  centerZ: number;
  buildings: Building[];
  state: TileState;
  objects: THREE.Object3D[];
  /** Lotes do build completo em andamento (troca só quando fecha). */
  pendingFull: THREE.Object3D[] | null;
  pendingFullOffset: number;
  /** Refino 44: impostor em lotes visíveis progressivos. */
  pendingImpostorOffset: number;
  /** Recebeu prédios novos depois de construído: reconstruir. */
  dirty: boolean;
}

interface Task {
  tile: StreamTile;
  kind: "full" | "impostor" | "downgrade";
  dist: number;
}

const centroidOf = (building: Building): [number, number] => {
  const polygon = building.polygon;
  let x = 0;
  let z = 0;
  for (const p of polygon) {
    x += p[0];
    z += p[1];
  }
  return [x / polygon.length, z / polygon.length];
};

export class BuildingStream {
  private readonly tiles = new Map<string, StreamTile>();
  private readonly roadGrid: RoadGrid;
  private readonly batchSize: number;
  private queue: Task[] = [];
  private lastPlanAt = 0;
  private lastFocus = new THREE.Vector3(Infinity, 0, Infinity);
  buildingsTotal = 0;

  constructor(
    private readonly tileWorld: TileWorld,
    private readonly roads: Road[],
    private readonly heightAt: (x: number, z: number) => number,
    private readonly options: BuildingStreamOptions,
  ) {
    this.roadGrid = createRoadGrid(roads);
    this.batchSize = options.batchSize ?? 90;
  }

  /** Refino 7: raio completo acompanha a qualidade sem reiniciar. */
  setFullRadius(fullRadius: number): void {
    this.options.fullRadius = fullRadius;
    this.options.downgradeRadius = Math.max(
      this.options.downgradeRadius, fullRadius + 320,
    );
    this.lastPlanAt = 0;
  }

  /** Agrupa prédios por tile. Tile já construído é marcado p/ refazer. */
  addBuildings(buildings: Building[]): void {
    for (const building of buildings) {
      const [cx, cz] = centroidOf(building);
      const tx = Math.floor(cx / TILE_SIZE);
      const tz = Math.floor(cz / TILE_SIZE);
      const key = `${tx},${tz}`;
      let tile = this.tiles.get(key);
      if (!tile) {
        tile = {
          tx, tz,
          centerX: (tx + 0.5) * TILE_SIZE,
          centerZ: (tz + 0.5) * TILE_SIZE,
          buildings: [],
          state: "pending",
          objects: [],
          pendingFull: null,
          pendingFullOffset: 0,
          pendingImpostorOffset: 0,
          dirty: false,
        };
        this.tiles.set(key, tile);
      }
      tile.buildings.push(building);
      if (tile.state !== "pending") tile.dirty = true;
      this.buildingsTotal += 1;
    }
    this.lastPlanAt = 0;
  }

  private distTo(tile: StreamTile, focus: THREE.Vector3): number {
    // Distância ao retângulo do tile (não ao centro).
    const dx = Math.max(
      tile.tx * TILE_SIZE - focus.x, 0,
      focus.x - (tile.tx + 1) * TILE_SIZE,
    );
    const dz = Math.max(
      tile.tz * TILE_SIZE - focus.z, 0,
      focus.z - (tile.tz + 1) * TILE_SIZE,
    );
    return Math.hypot(dx, dz);
  }

  private swap(tile: StreamTile, objects: THREE.Object3D[], state: TileState): void {
    if (tile.objects.length) this.tileWorld.removeObjects(tile.objects);
    tile.objects = objects;
    tile.state = state;
    tile.dirty = false;
    this.options.onBuiltObjects?.(objects);
    this.tileWorld.addDirect(
      tile.tx, tile.tz,
      objects.map((object) => ({
        object,
        layer: object.name === "walls" || object.name === "roofs" ||
            object.name === "volumes"
          ? "base" as const
          : "detail" as const,
      })),
    );
  }

  private buildImpostor(tile: StreamTile): void {
    // Refino 44: tile denso inteiro num lote estourava a fatia
    // (hitch no pouso). Impostor entra em lotes de ~120 prédios,
    // visível progressivamente; swap final fecha o tile.
    const BATCH = 120;
    if (tile.buildings.length <= BATCH) {
      const mesh = buildBuildingVolumes(tile.buildings, this.heightAt);
      tile.pendingImpostorOffset = 0;
      this.swap(tile, [mesh], "impostor");
      return;
    }
    const slice = tile.buildings.slice(
      tile.pendingImpostorOffset, tile.pendingImpostorOffset + BATCH);
    const mesh = buildBuildingVolumes(slice, this.heightAt);
    const done = tile.pendingImpostorOffset + slice.length >=
      tile.buildings.length;
    tile.pendingImpostorOffset = done ? 0 :
      tile.pendingImpostorOffset + slice.length;
    if (done) {
      // Refino 54: fecha o downgrade removendo full + lotes
      // parciais — antes full e impostor coexistiam p/ sempre
      // (telhados/paredes duplos após teleporte).
      const partials = tile.objects.filter(
        (o) => o.name === "volumes54");
      const keep = [...partials, mesh];
      const remove = tile.objects.filter((o) => !keep.includes(o));
      if (remove.length) this.tileWorld.removeObjects(remove);
      tile.objects = keep;
      tile.state = "impostor";
      tile.dirty = false;
      this.options.onBuiltObjects?.([mesh]);
      this.tileWorld.addDirect(tile.tx, tile.tz, [{
        object: mesh, layer: "base" as const,
      }]);
      return;
    }
    mesh.name = "volumes54";
    tile.objects = [...tile.objects, mesh];
    tile.state = "impostor";
    tile.dirty = true;
    this.options.onBuiltObjects?.([mesh]);
    this.tileWorld.addDirect(tile.tx, tile.tz, [{
      object: mesh, layer: "base" as const,
    }]);
  }
  private impostorDone(tile: StreamTile): boolean {
    return tile.pendingImpostorOffset === 0 && !tile.dirty;
  }

  /** Um lote do build completo; retorna true quando o tile fechou. */
  private buildFullBatch(tile: StreamTile): boolean {
    if (!tile.pendingFull) {
      tile.pendingFull = [];
      tile.pendingFullOffset = 0;
    }
    const slice = tile.buildings.slice(
      tile.pendingFullOffset, tile.pendingFullOffset + this.batchSize,
    );
    const group = buildBuildings(slice, this.roads, this.heightAt, {
      roadGrid: this.roadGrid,
    });
    this.options.onColliders?.(
      group.userData.physicsColliders as StaticCollider[]);
    this.options.onRefino16?.(group.userData.refino16 as {
      casa: number; conjunto: number; torre: number;
      tris: number; colliders: number;
    });
    for (const child of [...group.children]) tile.pendingFull.push(child);
    tile.pendingFullOffset += slice.length;
    if (tile.pendingFullOffset >= tile.buildings.length) {
      const batches = tile.pendingFull;
      tile.pendingFull = null;
      tile.pendingFullOffset = 0;
      this.swap(tile, mergeBatches(batches), "full");
      return true;
    }
    return false;
  }

  /**
   * Boot: constrói o entorno do spawn antes de liberar o jogo —
   * completo no raio de detalhe, impostor até `impostorRadius` —
   * cedendo a thread entre lotes e reportando progresso real.
   * O resto do mapa entra depois, em segundo plano (update()).
   */
  async buildNear(
    focus: THREE.Vector3,
    impostorRadius: number,
    onProgress: (doneBuildings: number, totalBuildings: number) => void,
  ): Promise<void> {
    const sorted = [...this.tiles.values()]
      .map((tile) => ({ tile, dist: this.distTo(tile, focus) }))
      .sort((a, b) => a.dist - b.dist);
    const boot = sorted.filter(({ dist }) => dist <= impostorRadius);
    const total = boot.reduce((sum, { tile }) => sum + tile.buildings.length, 0);
    let done = 0;
    const yieldFrame = () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    for (const { tile, dist } of boot) {
      if (dist <= this.options.fullRadius) {
        while (!this.buildFullBatch(tile)) {
          onProgress(done, total);
          await yieldFrame();
        }
      } else {
        this.buildImpostor(tile);
      }
      done += tile.buildings.length;
      onProgress(done, total);
      await yieldFrame();
    }
  }

  /**
   * Replaneja a fila conforme o foco (chamado no máximo 2x/s).
   * Refino 20: prioridade pelo score do orçamento por cena —
   * distância + rumo (à frente primeiro), full perto antes de
   * impostor longe, downgrade sempre por último e, na aérea
   * afastada, impostor antes de full (fachada é sub-pixel).
   */
  private plan(
    focus: THREE.Vector3, aerialDist: number,
    headingX = 0, headingZ = 0, scene: SceneKind = "pe",
  ): void {
    const tasks: Task[] = [];
    // Na vista aérea afastada ninguém precisa de fachada detalhada:
    // completo só quando o zoom está perto do chão.
    const wantFull = aerialDist === 0 || aerialDist <= 700;
    for (const tile of this.tiles.values()) {
      const dist = this.distTo(tile, focus);
      if (wantFull && dist <= this.options.fullRadius &&
          tile.state === "pending") {
        // Refino 44: impostor primeiro (pouso não nasce vazio
        // esperando o tile completo fechar), full na sequência.
        tasks.push({ tile, kind: "impostor", dist });
      } else if (wantFull && dist <= this.options.fullRadius &&
          (tile.state !== "full" || tile.dirty)) {
        tasks.push({ tile, kind: "full", dist });
      } else if (tile.state === "full" &&
          (dist > this.options.downgradeRadius || tile.dirty)) {
        tasks.push({ tile, kind: tile.dirty ? "full" : "downgrade", dist });
      } else if (tile.state === "pending" || tile.dirty) {
        tasks.push({ tile, kind: "impostor", dist });
      }
    }
    const score = (task: Task): number => {
      const dx = task.tile.centerX - focus.x;
      const dz = task.tile.centerZ - focus.z;
      const len = Math.hypot(dx, dz);
      const aheadDot = len > 1 && (headingX || headingZ)
        ? (dx * headingX + dz * headingZ) / len : 0;
      return streamTaskScore({
        kind: task.kind, dist: task.dist, aheadDot, scene, aerialDist,
      });
    };
    tasks.sort((a, b) => score(a) - score(b) || a.dist - b.dist);
    this.queue = tasks;
  }

  /**
   * Chamado a cada frame: processa a fila dentro do orçamento de
   * tempo (um lote pode passar um pouco; nunca o mapa inteiro).
   */
  update(
    focus: THREE.Vector3, aerialDist: number, budgetMs = 6,
    headingX = 0, headingZ = 0, scene: SceneKind = "pe",
  ): void {
    const now = performance.now();
    if (now - this.lastPlanAt > 500 ||
        focus.distanceToSquared(this.lastFocus) > 60 * 60) {
      this.lastPlanAt = now;
      this.lastFocus.copy(focus);
      this.plan(focus, aerialDist, headingX, headingZ, scene);
    }
    const deadline = now + budgetMs;
    while (this.queue.length && performance.now() < deadline) {
      const task = this.queue[0];
      const { tile } = task;
      if (task.kind === "full") {
        if (this.buildFullBatch(tile)) this.queue.shift();
      } else if (task.kind === "impostor") {
        this.buildImpostor(tile);
        if (this.impostorDone(tile)) this.queue.shift();
        else if (performance.now() >= deadline) break;
      } else {
        // Downgrade em lotes: só sai da fila quando fechar
        // (Refino 54; antes um lote bastava e o resto nunca vinha).
        this.buildImpostor(tile);
        if (this.impostorDone(tile)) this.queue.shift();
        else if (performance.now() >= deadline) break;
      }
    }
  }

  stats(): {
    tiles: number; fullTiles: number; impostorTiles: number;
    pendingTiles: number; queued: number; buildings: number;
    buildingsBuilt: number;
    queuedKinds: { full: number; impostor: number; downgrade: number };
  } {
    let fullTiles = 0;
    let impostorTiles = 0;
    let pendingTiles = 0;
    let buildingsBuilt = 0;
    for (const tile of this.tiles.values()) {
      if (tile.state === "full") fullTiles += 1;
      else if (tile.state === "impostor") impostorTiles += 1;
      else pendingTiles += 1;
      if (tile.state !== "pending" && !tile.dirty) {
        buildingsBuilt += tile.buildings.length;
      }
    }
    return {
      tiles: this.tiles.size,
      fullTiles,
      impostorTiles,
      pendingTiles,
      queued: this.queue.length,
      buildings: this.buildingsTotal,
      buildingsBuilt,
      queuedKinds: {
        full: this.queue.filter((t) => t.kind === "full").length,
        impostor: this.queue.filter((t) => t.kind === "impostor").length,
        downgrade: this.queue.filter((t) => t.kind === "downgrade").length,
      },
    };
  }
}

/**
 * Funde os lotes de um tile completo por camada (walls/roofs/
 * details/glazing/joinery): construir em lotes fatia o CPU, mas
 * desenhar lote a lote multiplicava os draw calls. Se a fusão
 * falhar (atributos incompatíveis), mantém os lotes como estão.
 */
function mergeBatches(batches: THREE.Object3D[]): THREE.Object3D[] {
  const byName = new Map<string, THREE.Mesh[]>();
  for (const object of batches) {
    const mesh = object as THREE.Mesh;
    const list = byName.get(mesh.name) ?? [];
    list.push(mesh);
    byName.set(mesh.name, list);
  }
  const merged: THREE.Object3D[] = [];
  for (const [name, meshes] of byName) {
    if (meshes.length === 1) {
      merged.push(meshes[0]);
      continue;
    }
    const geometry = mergeGeometries(
      meshes.map((mesh) => mesh.geometry as THREE.BufferGeometry), false,
    );
    if (!geometry) {
      merged.push(...meshes);
      continue;
    }
    const mesh = new THREE.Mesh(geometry, meshes[0].material);
    mesh.name = name;
    mesh.castShadow = meshes[0].castShadow;
    mesh.receiveShadow = meshes[0].receiveShadow;
    for (const source of meshes) {
      source.geometry.dispose();
      if (source.material !== mesh.material) {
        (source.material as THREE.Material).dispose();
      }
    }
    merged.push(mesh);
  }
  return merged;
}
