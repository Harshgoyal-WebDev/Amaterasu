import * as THREE from "three";
import { mulberry } from "./islandShape";

/**
 * Procedural ice for the glass doors, generated once on the CPU (tileable):
 *   normal     melted, uneven ice with sunken cracks and fine grain — it
 *              bends whatever is seen through the glass into wavy shapes
 *   roughness  (G) mostly clear, frosty white along the cracks and in patches
 */
function periodicNoise(period, rnd) {
  const g = new Float32Array(period * period).map(() => rnd());
  const at = (x, y) => g[(((y % period) + period) % period) * period + (((x % period) + period) % period)];
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = at(xi, yi);
    const b = at(xi + 1, yi);
    const c = at(xi, yi + 1);
    const d = at(xi + 1, yi + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
}

export function createIceMaps(size = 512, seed = 7) {
  const rnd = mulberry(seed);
  const octaves = [4, 8, 16, 32, 64].map((p) => ({ p, n: periodicNoise(p, rnd) }));
  const fbm = (u, v, from = 0, to = 5) => {
    let s = 0;
    let a = 0.5;
    let norm = 0;
    for (let o = from; o < to; o++) {
      const { p, n } = octaves[o];
      s += n(u * p, v * p) * a;
      norm += a;
      a *= 0.5;
    }
    return s / norm;
  };
  // ridged noise: thin, meandering creases (organic — no cell grid)
  const ridge = (u, v, from, to) => {
    const n = fbm(u, v, from, to);
    return 1 - Math.abs(n * 2 - 1);
  };
  const H = new Float32Array(size * size);
  const R = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      // domain warp: the ice looks melted and flowed
      const wu = u + (fbm(u, v, 0, 3) - 0.5) * 0.35;
      const wv = v + (fbm(u + 0.37, v + 0.71, 0, 3) - 0.5) * 0.35;
      const melt = fbm(wu, wv, 0, 4); // big soft undulations
      const crease = Math.pow(ridge(wu + 0.13, wv + 0.29, 1, 4), 10); // sparse sharp creases
      const crackle = Math.pow(ridge(wu * 1.0 + 0.5, wv * 1.0 + 0.9, 2, 5), 14); // finer crackle
      const grain = fbm(u, v, 3, 5);
      // frost lives in patches (where the ice turned white and crackled)
      const patch = THREE.MathUtils.smoothstep(fbm(wu + 0.5, wv + 0.2, 0, 3), 0.55, 0.72);
      H[y * size + x] = melt * 1.0 + crease * 0.18 - crackle * 0.06 * patch + grain * 0.04;
      R[y * size + x] = Math.min(1, 0.05 + patch * (0.35 + crackle * 0.65 + grain * 0.2) + crease * 0.25);
    }
  }
  const normal = new Uint8Array(size * size * 4);
  const rough = new Uint8Array(size * size * 4);
  const strength = 14;
  const h = (x, y) => H[(((y + size) % size) * size) + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (h(x + 1, y) - h(x - 1, y)) * strength;
      const dy = (h(x, y + 1) - h(x, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      normal[i] = (-dx / l) * 127.5 + 127.5;
      normal[i + 1] = (-dy / l) * 127.5 + 127.5;
      normal[i + 2] = (1 / l) * 127.5 + 127.5;
      normal[i + 3] = 255;
      const r = R[y * size + x] * 255;
      rough[i] = r;
      rough[i + 1] = r; // (three reads roughness from G)
      rough[i + 2] = r;
      rough[i + 3] = 255;
    }
  }
  const make = (data) => {
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.colorSpace = THREE.NoColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { normal: make(normal), roughness: make(rough) };
}
