// The PlayStation look: a small render target blown up with hard pixels, vertices
// snapped to that pixel grid (the PS1 "wobble"), flat shading and nearest-filtered
// textures.

import * as THREE from 'three';

export const RENDER_HEIGHT = 240;

/** Shared by every material: the pixel grid vertices snap to (half the render size). */
const snap = { value: new THREE.Vector2(160, 120) };

export function setSnapGrid(width: number, height: number) {
  snap.value.set(width / 2, height / 2);
}

export function ps1<T extends THREE.Material>(mat: T): T {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSnap = snap;
    shader.vertexShader = 'uniform vec2 uSnap;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      gl_Position.xy = floor(gl_Position.xy / gl_Position.w * uSnap + 0.5) / uSnap * gl_Position.w;`,
    );
  };
  return mat;
}

export function lambert(color: THREE.ColorRepresentation, opts: THREE.MeshLambertMaterialParameters = {}) {
  return ps1(new THREE.MeshLambertMaterial({ color, flatShading: true, ...opts }));
}

export function pixelTexture(canvas: HTMLCanvasElement, repeat = false) {
  const t = new THREE.CanvasTexture(canvas);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------------------------------------------------------------- tiny pixel font

const GLYPHS: Record<string, string> = {
  '0': '111101101101111', '1': '010110010010111', '2': '111001111100111', '3': '111001111001111',
  '4': '101101111001001', '5': '111100111001111', '6': '111100111101111', '7': '111001001001001',
  '8': '111101111101111', '9': '111101111001111',
  A: '111101111101101', E: '111100111100111', H: '101101111101101', M: '101111111101101',
  O: '111101101101111', W: '101101111111101', Y: '101101111010010',
  Q: '111101101111001', T: '111010010010010', ':': '000010000010000', '-': '000000111000000',
  B: '110101110101110', C: '111100100100111', D: '110101101101110', F: '111100110100100',
  G: '111100101101111', I: '111010010010111', J: '001001001101111', K: '101101110101101',
  L: '100100100100111', N: '110101101101101', P: '111101111100100', R: '110101110101101',
  S: '111100111001111', U: '101101101101111', V: '101101101101010', X: '101101010101101',
  Z: '111001010100111', '!': '010010010000010', '.': '000000000000010', '+': '000010111010000',
};

/**
 * Plot text into a canvas, pixel by pixel. `right` and `down` are the canvas
 * directions (col, row) that the text's own right and down point along, so the
 * text can face any way on the field.
 */
export function drawPixelText(
  ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, scale: number,
  right: [number, number] = [1, 0], down: [number, number] = [0, 1],
) {
  const w = text.length * 4 - 1;
  const ox = -w / 2, oy = -2.5;
  [...text].forEach((ch, i) => {
    const g = GLYPHS[ch];
    if (!g) return;
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 3; c++) {
        if (g[r * 3 + c] !== '1') continue;
        const tx = (ox + i * 4 + c) * scale, ty = (oy + r) * scale;
        const col = cx + tx * right[0] + ty * down[0];
        const row = cy + tx * right[1] + ty * down[1];
        // the scaled pixel spans `scale` along both text axes
        const x0 = Math.min(col, col + scale * right[0] + scale * down[0]);
        const y0 = Math.min(row, row + scale * right[1] + scale * down[1]);
        ctx.fillRect(Math.round(x0), Math.round(y0), scale, scale);
      }
    }
  });
}
