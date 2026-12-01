import * as THREE from 'three';
import { Q } from '../core/Quality';

/**
 * Canvas atlas (a strip of `tiles` square tiles) -> mip-mapped texture. Transparent pixels of every leaf tile (index >= firstLeaf) are filled with the
 * tile's average leaf colour, so the mip-maps and the soft edges do not get dark halos.
 */
export function atlasTexture(c: CanvasRenderingContext2D, W: number, H: number, tiles: number, firstLeaf: number): THREE.DataTexture {
  const tw = Math.round(W / tiles);
  const img = c.getImageData(0, 0, W, H);
  const d = img.data;
  for (let t = firstLeaf; t < tiles; t++) {
    let sr = 0, sg = 0, sb = 0, n = 0;
    for (let y = 0; y < H; y++) {
      for (let x = t * tw; x < Math.min(W, (t + 1) * tw); x++) {
        const i = (y * W + x) * 4;
        if (d[i + 3] > 200) { sr += d[i]; sg += d[i + 1]; sb += d[i + 2]; n++; }
      }
    }
    if (n === 0) continue;
    const ar = Math.round(sr / n), ag = Math.round(sg / n), ab = Math.round(sb / n);
    for (let y = 0; y < H; y++) {
      for (let x = t * tw; x < Math.min(W, (t + 1) * tw); x++) {
        const i = (y * W + x) * 4;
        if (d[i + 3] < 128) { d[i] = ar; d[i + 1] = ag; d[i + 2] = ab; }
      }
    }
  }
  const tex = new THREE.DataTexture(new Uint8Array(d.buffer), W, H, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapT = THREE.RepeatWrapping; // the bark tile repeats along long trunks
  tex.anisotropy = Math.min(16, Q.maxAniso);
  tex.needsUpdate = true;
  return tex;
}
