import * as THREE from "three";
import { ISLAND } from "../../config";
import { island } from "../journey/journeyPath";
import { fbm, outsideRim, streamHalfWidth, streamX, terrainHeight, pool } from "./islandShape";
const POND_END = () => pool.u + pool.along + 6;

/**
 * The island's ground: one heightfield over its bounds (the stream channel,
 * banks, rugged hills, cliffs at the rim), a rough rocky underside hanging
 * into space, and a small height texture that tells the water where its
 * shore is. All built once, on the CPU, from islandShape.js.
 */

/** Terrain heightfield in world space, `step` m between vertices. */
export function buildTerrain(step) {
  const [x0, x1] = ISLAND.bounds.x;
  const [u0, u1] = ISLAND.bounds.u;
  const nx = Math.round((x1 - x0) / step);
  const nu = Math.round((u1 - u0) / step);
  const positions = new Float32Array((nx + 1) * (nu + 1) * 3);
  let k = 0;
  for (let j = 0; j <= nu; j++) {
    const u = u0 + ((u1 - u0) * j) / nu;
    for (let i = 0; i <= nx; i++) {
      const x = x0 + ((x1 - x0) * i) / nx;
      positions[k++] = x;
      positions[k++] = island.water + terrainHeight(x, u);
      positions[k++] = island.z0 - u;
    }
  }
  const index = new Uint32Array(nx * nu * 6);
  k = 0;
  for (let j = 0; j < nu; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const b = a + 1;
      const c = a + nx + 1;
      const d = c + 1;
      // (wound so the faces look up: +y, with u running towards -z)
      index[k++] = a;
      index[k++] = b;
      index[k++] = c;
      index[k++] = b;
      index[k++] = d;
      index[k++] = c;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** The rocky underside: rings from the rim tapering down into a jagged point. */
export function buildUnderside() {
  const ANGLES = 72;
  const RINGS = 9;
  const E = ISLAND.edge;
  const uc = (E.u[0] + E.u[1]) / 2;
  const positions = [];
  // the rim, found by marching out along each angle
  const rim = [];
  for (let a = 0; a < ANGLES; a++) {
    const t = (a / ANGLES) * Math.PI * 2;
    const dx = Math.cos(t);
    const du = Math.sin(t);
    let r = 20;
    while (r < 400 && outsideRim(dx * r, uc + du * r) < 2) r += 2;
    rim.push([dx * r, uc + du * r]);
  }
  const depth = 150;
  for (let ring = 0; ring <= RINGS; ring++) {
    const t = ring / RINGS;
    const shrink = Math.pow(1 - t, 1.3) * 0.98 + 0.02;
    const y = -E.drop - 6 - Math.pow(t, 0.85) * depth;
    for (let a = 0; a < ANGLES; a++) {
      const [x, u] = rim[a];
      const jag = ring === 0 ? 0 : 1 + 0.22 * fbm(a * 0.31 + ring * 1.7, ring * 0.9, 3);
      const px = x * shrink * jag;
      const pu = uc + (u - uc) * shrink * jag;
      positions.push(px, island.water + y + (ring === 0 ? 0 : fbm(a * 0.5, ring * 2.3, 2) * 9), island.z0 - pu);
    }
  }
  positions.push(0, island.water - E.drop - depth - 40, island.z0 - uc); // the tip
  const tip = positions.length / 3 - 1;
  const index = [];
  for (let ring = 0; ring < RINGS; ring++) {
    for (let a = 0; a < ANGLES; a++) {
      const i0 = ring * ANGLES + a;
      const i1 = ring * ANGLES + ((a + 1) % ANGLES);
      const j0 = i0 + ANGLES;
      const j1 = i1 + ANGLES;
      index.push(i0, j0, i1, i1, j0, j1);
    }
  }
  for (let a = 0; a < ANGLES; a++) index.push(RINGS * ANGLES + a, tip, RINGS * ANGLES + ((a + 1) % ANGLES));
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(index);
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const flat = geometry.toNonIndexed(); // faceted, like broken rock
  flat.computeVertexNormals();
  geometry.dispose();
  return flat;
}

/** The water's region: around the stream and the pool (island coords). */
export const waterBounds = (() => {
  let xMin = Infinity;
  let xMax = -Infinity;
  for (let u = ISLAND.edge.u[0]; u <= POND_END(); u += 2) {
    const hw = streamHalfWidth(u) + 6;
    xMin = Math.min(xMin, streamX(u) - hw);
    xMax = Math.max(xMax, streamX(u) + hw);
  }
  xMin = Math.min(xMin, pool.x - pool.radius - 6);
  xMax = Math.max(xMax, pool.x + pool.radius + 6);
  return { x: [xMin, xMax], u: [ISLAND.edge.u[0] + 10, POND_END()] };
})();

/** Ground heights under the water (8-bit, -range..+range m), for its shoreline and depth. */
export const SHORE_RANGE = 1.6;
export function buildShoreTexture(width = 96, height = 768) {
  const data = new Uint8Array(width * height);
  const [x0, x1] = waterBounds.x;
  const [u0, u1] = waterBounds.u;
  for (let j = 0; j < height; j++) {
    const u = u0 + ((u1 - u0) * j) / (height - 1);
    for (let i = 0; i < width; i++) {
      const x = x0 + ((x1 - x0) * i) / (width - 1);
      const h = terrainHeight(x, u);
      data[j * width + i] = Math.round(THREE.MathUtils.clamp((h + SHORE_RANGE) / (2 * SHORE_RANGE), 0, 1) * 255);
    }
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RedFormat, THREE.UnsignedByteType);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** The water surface: a ribbon along the stream, widening over the pool (world space). */
export function buildWaterGeometry() {
  const positions = [];
  const index = [];
  const [u0, u1] = waterBounds.u;
  let rows = 0;
  for (let u = u0; u <= u1 + 0.01; u += 2) {
    const c = streamX(u);
    let hw = streamHalfWidth(u) + 5;
    const k = (u - pool.u) / (pool.along + 6);
    if (Math.abs(k) < 1) hw = Math.max(hw, (pool.radius + 6) * Math.sqrt(1 - k * k) + Math.abs(c - pool.x));
    positions.push(c - hw, island.water, island.z0 - u, c + hw, island.water, island.z0 - u);
    rows++;
  }
  for (let r = 0; r < rows - 1; r++) {
    const a = r * 2;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(index);
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeBoundingSphere();
  return geometry;
}
