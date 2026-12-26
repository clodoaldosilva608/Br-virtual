import * as THREE from "three";

/**
 * Refino 5 — mapas PBR baratos derivados do canvas procedural.
 *
 * Antes o mesmo desenho colorido servia de bump E de roughnessMap:
 * junta escura virava "lisa" e pedra clara virava "áspera", o
 * inverso do material real, e o brilho do sol lia como plástico.
 * Aqui roughness e normal nascem da luminância em meia resolução
 * (512 p/ canvas 1024, 256 p/ 512): custo de GPU declarado em
 * tools/refino5_audit.py, 0 draw call novo, sem asset externo.
 */
export interface PbrOptions {
  /** Faixa de roughness: escuro (junta/umidade) -> claro (topo gasto). */
  roughDark: number;
  roughLight: number;
  /** Força do normal derivado (0 = sem normalMap). */
  normalStrength?: number;
}

export interface PbrMaps {
  rough: THREE.CanvasTexture;
  normal?: THREE.CanvasTexture;
}

const coarse = (): boolean =>
  typeof window !== "undefined" &&
  window.matchMedia("(pointer: coarse)").matches;

export function derivePbr(canvas: HTMLCanvasElement, opts: PbrOptions): PbrMaps {
  const size = Math.max(64, Math.floor(canvas.width / 2));
  const small = document.createElement("canvas");
  small.width = small.height = size;
  const sctx = small.getContext("2d", { willReadFrequently: true })!;
  sctx.drawImage(canvas, 0, 0, size, size);
  const src = sctx.getImageData(0, 0, size, size).data;
  const lum = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    lum[i] = (0.2126 * src[i * 4] + 0.7152 * src[i * 4 + 1] +
      0.0722 * src[i * 4 + 2]) / 255;
  }
  const roughCanvas = document.createElement("canvas");
  roughCanvas.width = roughCanvas.height = size;
  const rctx = roughCanvas.getContext("2d")!;
  const roughImg = rctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    // Junta/umidade (escuro) segura água e brilha menos difuso mas
    // reflete mais especular: roughness menor. Topo gasto e poeira
    // (claro) espalham: roughness maior.
    const v = Math.round(255 * THREE.MathUtils.clamp(
      opts.roughDark + (opts.roughLight - opts.roughDark) * lum[i], 0, 1));
    roughImg.data.set([v, v, v, 255], i * 4);
  }
  rctx.putImageData(roughImg, 0, 0);
  const rough = new THREE.CanvasTexture(roughCanvas);
  rough.wrapS = rough.wrapT = THREE.RepeatWrapping;
  rough.anisotropy = coarse() ? 2 : 4;

  let normal: THREE.CanvasTexture | undefined;
  const strength = opts.normalStrength ?? 0;
  if (strength > 0) {
    const nCanvas = document.createElement("canvas");
    nCanvas.width = nCanvas.height = size;
    const nctx = nCanvas.getContext("2d")!;
    const img = nctx.createImageData(size, size);
    const at = (x: number, y: number): number =>
      lum[((y + size) % size) * size + ((x + size) % size)];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // Sobel com wrap (tile sem costura).
        const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) -
          (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
        const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) -
          (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
        const nx = -dx * strength;
        const ny = dy * strength; // canvas y p/ baixo, UV v p/ cima
        const inv = 1 / Math.hypot(nx, ny, 1);
        img.data.set([
          Math.round((nx * inv * 0.5 + 0.5) * 255),
          Math.round((ny * inv * 0.5 + 0.5) * 255),
          Math.round((inv * 0.5 + 0.5) * 255),
          255,
        ], (y * size + x) * 4);
      }
    }
    nctx.putImageData(img, 0, 0);
    normal = new THREE.CanvasTexture(nCanvas);
    normal.wrapS = normal.wrapT = THREE.RepeatWrapping;
    normal.anisotropy = coarse() ? 2 : 4;
  }
  return { rough, normal };
}
