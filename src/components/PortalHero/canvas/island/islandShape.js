import { ISLAND } from "../../config";
import { PROJECTS } from "../../content";

/**
 * The Temporal Island's shape as pure functions of island coordinates
 * (x across, u metres downstream, heights relative to the water). Shared by
 * the camera path (it follows the stream), the terrain, the water's shoreline
 * and every placement, so they always agree. Deterministic.
 */

/* ---------------- seeded 2D simplex noise ---------------- */
function makeNoise(seed) {
  const perm = new Uint8Array(512);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  let s = seed >>> 0;
  for (let i = 255; i > 0; i--) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const G = [[1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]];
  const F2 = 0.5 * (Math.sqrt(3) - 1);
  const G2 = (3 - Math.sqrt(3)) / 6;
  /** -1..1 */
  return (x, y) => {
    const t = (x + y) * F2;
    const i = Math.floor(x + t);
    const j = Math.floor(y + t);
    const t0 = (i + j) * G2;
    const x0 = x - (i - t0);
    const y0 = y - (j - t0);
    const i1 = x0 > y0 ? 1 : 0;
    const j1 = 1 - i1;
    const x1 = x0 - i1 + G2;
    const y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2;
    const y2 = y0 - 1 + 2 * G2;
    const ii = i & 255;
    const jj = j & 255;
    let n = 0;
    let c = 0.5 - x0 * x0 - y0 * y0;
    if (c > 0) {
      const g = G[perm[ii + perm[jj]] & 7];
      c *= c;
      n += c * c * (g[0] * x0 + g[1] * y0);
    }
    c = 0.5 - x1 * x1 - y1 * y1;
    if (c > 0) {
      const g = G[perm[ii + i1 + perm[jj + j1]] & 7];
      c *= c;
      n += c * c * (g[0] * x1 + g[1] * y1);
    }
    c = 0.5 - x2 * x2 - y2 * y2;
    if (c > 0) {
      const g = G[perm[ii + 1 + perm[jj + 1]] & 7];
      c *= c;
      n += c * c * (g[0] * x2 + g[1] * y2);
    }
    return 70 * n;
  };
}

const noise = makeNoise(ISLAND.seed);
const noiseB = makeNoise(ISLAND.seed + 17);

export const fbm = (x, y, octaves = 4) => {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += noise(x * f, y * f) * amp;
    f *= 2.03;
    amp *= 0.5;
  }
  return sum; // ≈ -1..1
};
/** Ridged fbm 0..1: sharp crests (jagged rock). */
export const ridged = (x, y, octaves = 4) => {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    let n = 1 - Math.abs(noiseB(x * f, y * f));
    n *= n;
    sum += n * amp;
    norm += amp;
    f *= 2.1;
    amp *= 0.5;
  }
  return sum / norm;
};

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const smooth = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/* ---------------- the stream ---------------- */
const S = ISLAND.stream;
// (it starts right at the near rim: its channel is the way in, low between the hills)
const STREAM_START = ISLAND.edge.u[0] - 30;
const sines = (terms, u) => terms.reduce((sum, [a, f, ph]) => sum + a * Math.sin(f * u + ph), 0);

/** Stream centre line (x) at u: mostly straight, gently meandering. */
export const streamX = (u) => sines(S.meander, u) * smooth(ISLAND.straightUntil - 70, ISLAND.straightUntil, u); // (straight in from the rim)

/** 0 before the spring and past the pool, 1 along the stream. */
const streamOn = (u) => smooth(STREAM_START, STREAM_START + 26, u) * (1 - smooth(S.pool.u - 2, S.pool.u + S.pool.along * 0.8, u));

/** Half the stream's width at u (0 where there is no stream). */
export const streamHalfWidth = (u) => (0.5 * (S.width + sines(S.widthVariation, u)) + smooth(S.pool.start, S.pool.u, u) * 2.5) * streamOn(u);

export const pool = { x: streamX(S.pool.u), u: S.pool.u, radius: S.pool.radius, along: S.pool.along };
/** 0 at the pond's centre, 1 at its (oval) rim. */
export const poolDistance = (x, u) => Math.hypot((x - pool.x) / pool.radius, (u - pool.u) / pool.along);

/** Signed distance (m) to the water's edge: negative in the water. */
export function shoreDistance(x, u) {
  const dx = Math.abs(x - streamX(u)) - streamHalfWidth(u) + (1 - streamOn(u)) * 30;
  const a = Math.atan2((u - pool.u) / pool.along, (x - pool.x) / pool.radius);
  const dp = (poolDistance(x, u) - (1 + 0.1 * noise(Math.cos(a) * 1.3 + 5, Math.sin(a) * 1.3))) * pool.radius;
  const d = Math.min(dx, dp);
  // irregular, rocky shoreline
  return d + 0.9 * noise(x * 0.17, u * 0.17) + 0.35 * noise(x * 0.6 + 9, u * 0.6);
}

/* ---------------- the island's rim ---------------- */
const E = ISLAND.edge;
const EU0 = (E.u[0] + E.u[1]) / 2;
const EU = (E.u[1] - E.u[0]) / 2;
/** Metres beyond the island's rim (≤ 0 on the island). */
export function outsideRim(x, u) {
  const a = Math.atan2((u - EU0) / EU, x / E.x);
  const r = Math.pow(Math.pow(Math.abs(x / E.x), 4) + Math.pow(Math.abs((u - EU0) / EU), 4), 0.25);
  const wobble = 0.045 * noise(Math.cos(a) * 2.2, Math.sin(a) * 2.2) + 0.02 * noise(Math.cos(a) * 7, Math.sin(a) * 7);
  return (r - 1 - wobble) * Math.min(E.x, EU);
}

/* ---------------- terrain height (m above the water) ---------------- */
export function terrainHeight(x, u) {
  const d = shoreDistance(x, u);
  // the stream bed, deeper in the middle
  // (the pond sinks into a deep bowl towards its middle: the cube floats in it)
  const bowl = S.pool.depth * (1 - smooth(0.1, 1.15, poolDistance(x, u)));
  const bed = -0.45 - 0.7 * smooth(0, 3.5, -d) - bowl + 0.08 * noise(x * 0.5, u * 0.5);
  // low rocky banks, rising into rugged ground and jagged outcrops further out
  const bank = 0.4 + 0.55 * (fbm(x * 0.08, u * 0.08, 3) * 0.5 + 0.5) + ridged(x * 0.24, u * 0.24, 3) * 0.55 * smooth(0, 3, d);
  // (lower towards the near rim: the reveal glide looks out over it, not into a wall)
  const nearRim = 0.3 + 0.7 * smooth(E.u[0] + 10, -30, u);
  const hills =
    ((13 * (fbm(x * 0.017 + 3.1, u * 0.017, 4) * 0.5 + 0.5) + 7 * ridged(x * 0.045, u * 0.045, 4)) * smooth(6, 42, d) +
      Math.pow(ridged(x * 0.11 + 7, u * 0.11, 3), 2) * 4.5 * smooth(9, 26, d)) *
    nearRim;
  let h = bed + (bank + hills - bed) * smooth(-0.8, 2.4, d);
  // past the rim: cliffs falling away into space
  const out = outsideRim(x, u);
  if (out > -6) h -= E.drop * smooth(-6, 10, out) + Math.max(out, 0) * 1.5;
  return h;
}

/* ---------------- project doors ---------------- */
const D = ISLAND.doors;
const rndDoors = mulberry(ISLAND.seed + 5);
/** One per project: alternating banks, each a little different. */
export const doorPlacements = PROJECTS.map((project, i) => {
  const u = D.first + i * D.spacing + (rndDoors() - 0.5) * 4;
  const side = i % 2 === 0 ? -1 : 1; // left bank first
  const lateral = streamHalfWidth(u) + D.bank + D.size[0] * 0.5 + rndDoors() * 1.2;
  const scale = 0.94 + rndDoors() * 0.14;
  // the stream's heading here (it meanders): the door turns with it
  const heading = -Math.atan((streamX(u + 1) - streamX(u - 1)) / 2);
  return {
    index: i,
    project,
    u,
    side,
    lateral,
    scale,
    yaw: heading - side * (D.yaw + (rndDoors() - 0.5) * 0.22),
    roll: (rndDoors() - 0.5) * 0.07,
    lean: (rndDoors() - 0.3) * 0.06,
    seed: 11 + i * 37,
  };
});

/** Where door i stands (island coords). `inward` 0..1 pulls it towards the stream. */
export function doorAnchor(door, inward = 0) {
  const lateral = door.lateral * (1 - inward) + (streamHalfWidth(door.u) + D.size[0] * 0.5 + 1) * inward;
  const x = streamX(door.u) + door.side * lateral;
  // the ground under its platform's footprint: the platform's top stands clear
  // of its highest point, its base sinks below its lowest
  let lo = Infinity;
  let hi = -Infinity;
  for (const [ox, ou] of [[0, 0], [-3.2, -2], [3.2, -2], [-3.2, 2], [3.2, 2], [0, -2.4], [0, 2.4]]) {
    const g = terrainHeight(x + ox, door.u + ou);
    lo = Math.min(lo, g);
    hi = Math.max(hi, g);
  }
  const top = Math.max(hi, 0.2) + 0.95;
  return { x, y: top, u: door.u, base: lo - 0.8 };
}

/* ---------------- the end: the particle cube, floating in the pond ---------------- */
export const crystalAnchor = { x: pool.x, y: ISLAND.crystal.lift, u: pool.u };
