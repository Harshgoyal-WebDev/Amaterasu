import * as THREE from "three";
import { ISLAND, ISLAND_LOOK } from "../../config";
import { getNoiseTexture } from "../noiseTexture";
import { curve, island, marks } from "../journey/journeyPath";
import { mulberry, outsideRim, pool, shoreDistance, streamHalfWidth, streamX, terrainHeight } from "./islandShape";

/**
 * The island's air: floating motes (a few hovering just over the water,
 * drifting in towards the contact portal as you arrive), low violet mist
 * along the stream, and the cloud banks the camera flies out through as it
 * leaves the tunnel. One draw call each.
 */

/* ---------------- motes ---------------- */
const moteVertex = /* glsl */ `
uniform float uTime;
uniform float uPixel;
uniform vec3  uPortal;
uniform float uConverge;
uniform float uFogDensity;
attribute float aSeed;
attribute float aSize;
varying float vAlpha;
varying float vHot;
void main() {
  vec3 p = position + vec3(sin(uTime * 0.13 + aSeed * 40.0), sin(uTime * 0.11 + aSeed * 23.0) * 0.6, cos(uTime * 0.12 + aSeed * 31.0)) * (0.6 + aSeed);
  // near the portal, the motes are drawn in towards it (looping, as you arrive)
  vec3 toP = uPortal - p;
  float near = exp(-length(toP) / 28.0) * uConverge;
  float cycle = fract(uTime * 0.045 + aSeed * 7.0);
  p += toP * near * cycle * 0.85;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = -mv.z;
  gl_PointSize = clamp(aSize * uPixel / max(dist, 0.1), 1.0, 9.0);
  float twinkle = 0.55 + 0.45 * sin(uTime * (0.7 + aSeed * 2.0) + aSeed * 60.0);
  vAlpha = twinkle * smoothstep(0.6, 3.0, dist) * (1.0 - near * smoothstep(0.75, 1.0, cycle)) * exp(-uFogDensity * uFogDensity * dist * dist);
  vHot = step(0.9, aSeed);
}
`;
const moteFragment = /* glsl */ `
uniform vec3  uColor;
uniform float uIntensity;
varying float vAlpha;
varying float vHot;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float d = dot(c, c);
  if (d > 1.0) discard;
  vec3 col = mix(uColor, vec3(0.92, 0.85, 1.0), vHot * 0.7);
  gl_FragColor = vec4(col * exp(-d * 3.0) * vAlpha * uIntensity * (0.7 + vHot * 1.5), 1.0);
}
`;

function createMotes(count) {
  const rnd = mulberry(ISLAND.seed + 333);
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  const sizes = new Float32Array(count);
  const p = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    let x;
    let u;
    let y;
    if (i < count * 0.18) {
      // hovering just over the water
      u = ISLAND.edge.u[0] + 30 + rnd() * (pool.u + 10 - ISLAND.edge.u[0] - 30);
      x = streamX(u) + (rnd() - 0.5) * 2 * streamHalfWidth(u) * 0.9;
      y = 0.15 + Math.pow(rnd(), 2) * 1.3;
    } else {
      u = ISLAND.edge.u[0] + rnd() * (ISLAND.edge.u[1] - ISLAND.edge.u[0]);
      x = streamX(u) + (rnd() - 0.5) * 2 * (6 + Math.pow(rnd(), 1.5) * 70);
      if (outsideRim(x, u) > 0) x *= 0.6;
      y = Math.max(terrainHeight(x, u), 0) + 0.5 + Math.pow(rnd(), 1.7) * 22;
    }
    island.toWorld(x, y, u, p);
    positions.set([p.x, p.y, p.z], i * 3);
    seeds[i] = rnd();
    sizes[i] = 0.03 + Math.pow(rnd(), 3) * 0.08;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
  geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geometry.computeBoundingSphere();
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixel: { value: 500 },
      uFogDensity: { value: 0 },
      uPortal: { value: island.toWorld(pool.x, ISLAND.crystal.lift, pool.u) },
      uConverge: { value: 0 },
      uColor: { value: new THREE.Color("#B58BFF") },
      uIntensity: { value: ISLAND_LOOK.motes },
    },
    vertexShader: moteVertex,
    fragmentShader: moteFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geometry, material);
  points.renderOrder = 4;
  return points;
}

/* ---------------- mist + clouds: soft camera-facing noise banks ---------------- */
const bankVertex = /* glsl */ `
attribute vec3  iCenter;
attribute vec2  iSize;
attribute float iSeed;
varying vec2  vUv;
varying vec3  vWorld;
varying float vSeed;
void main() {
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 w = iCenter + right * position.x * iSize.x + up * position.y * iSize.y;
  vUv = uv;
  vWorld = w;
  vSeed = iSeed;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}
`;
const bankFragment = /* glsl */ `
uniform sampler2D tNoise;
uniform float uTime;
uniform vec3  uColor;
uniform float uIntensity;
uniform float uNear;
uniform float uFogDensity;
varying vec2  vUv;
varying vec3  vWorld;
varying float vSeed;
void main() {
  vec2 c = vUv - 0.5;
  float shape = smoothstep(0.5, 0.12, length(c));
  vec2 q = vUv * 1.4 + vSeed * 7.0;
  float n = texture2D(tNoise, q * 0.5 + vec2(uTime * 0.006, -uTime * 0.004)).r * 0.6
          + texture2D(tNoise, q * 1.2 - vec2(uTime * 0.01, 0.0)).b * 0.4;
  n = smoothstep(0.42, 0.9, n); // (lumpy, with dark gaps)
  float dist = length(vWorld - cameraPosition);
  float fade = smoothstep(uNear * 0.3, uNear, dist) * exp(-uFogDensity * uFogDensity * dist * dist);
  gl_FragColor = vec4(uColor * n * shape * fade * uIntensity, 1.0);
}
`;

function createBanks(items, { color, near }) {
  const n = items.length;
  const iCenter = new Float32Array(n * 3);
  const iSize = new Float32Array(n * 2);
  const iSeed = new Float32Array(n);
  items.forEach((it, i) => {
    iCenter.set([it.p.x, it.p.y, it.p.z], i * 3);
    iSize.set(it.size, i * 2);
    iSeed[i] = it.seed;
  });
  const plane = new THREE.PlaneGeometry(1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = plane.index;
  geometry.setAttribute("position", plane.attributes.position);
  geometry.setAttribute("uv", plane.attributes.uv);
  geometry.setAttribute("iCenter", new THREE.InstancedBufferAttribute(iCenter, 3));
  geometry.setAttribute("iSize", new THREE.InstancedBufferAttribute(iSize, 2));
  geometry.setAttribute("iSeed", new THREE.InstancedBufferAttribute(iSeed, 1));
  geometry.instanceCount = n;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      tNoise: { value: getNoiseTexture() },
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uIntensity: { value: 1 },
      uNear: { value: near },
      uFogDensity: { value: 0 },
    },
    vertexShader: bankVertex,
    fragmentShader: bankFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return mesh;
}

export function createIslandFx(density = 1) {
  const rnd = mulberry(ISLAND.seed + 777);
  const motes = createMotes(Math.round(ISLAND.motes * density));

  // mist: low banks along the stream, a few round the pool
  const mistItems = [];
  for (let i = 0; i < ISLAND.mist; i++) {
    const u = ISLAND.edge.u[0] + 30 + ((i + rnd()) / ISLAND.mist) * (pool.u + 30 - ISLAND.edge.u[0] - 30);
    let x = streamX(u) + (rnd() - 0.5) * 2 * (streamHalfWidth(u) + 6 + rnd() * 10);
    if (shoreDistance(x, u) > 14) x = streamX(u);
    mistItems.push({ p: island.toWorld(x, Math.max(terrainHeight(x, u), 0) + 0.7 + rnd() * 0.9, u), size: [12 + rnd() * 14, 3 + rnd() * 2.5], seed: rnd() });
  }
  const mist = createBanks(mistItems, { color: "#5B1CC4", near: 5 });

  // clouds: the banks the camera flies out through, then far below and round the island
  const cloudItems = [];
  const T = new THREE.Vector3();
  const N = new THREE.Vector3();
  const B = new THREE.Vector3();
  for (let i = 0; i < ISLAND.clouds; i++) {
    const below = i >= ISLAND.clouds * 0.6;
    if (!below) {
      const s = marks.tubeEnd - 0.012 + rnd() * (marks.exit + 0.04 - marks.tubeEnd);
      curve.getTangentAt(s, T);
      N.crossVectors(T, new THREE.Vector3(0, 1, 0)).normalize();
      B.crossVectors(N, T).normalize();
      const a = rnd() * Math.PI * 2;
      const r = 14 + rnd() * 40; // (around the way out, not on it: they part as you pass)
      const p = curve.getPointAt(s).addScaledVector(N, Math.cos(a) * r).addScaledVector(B, Math.sin(a) * r);
      cloudItems.push({ p, size: [28 + rnd() * 40, 20 + rnd() * 26], seed: rnd() });
    } else {
      // a sea of cloud far beneath the island (seen from the reveal glide)
      const u = ISLAND.edge.u[0] - 60 + rnd() * (ISLAND.edge.u[1] - ISLAND.edge.u[0] + 120);
      const x = (rnd() - 0.5) * 360;
      cloudItems.push({ p: island.toWorld(x, -70 - rnd() * 60, u), size: [90 + rnd() * 90, 50 + rnd() * 40], seed: rnd() });
    }
  }
  const clouds = createBanks(cloudItems, { color: "#6A2FD0", near: 22 });
  for (const o of [motes, mist, clouds]) o.layers.enable(ISLAND.layer);

  const group = new THREE.Group();
  group.add(motes, mist, clouds);
  const mu = motes.material.uniforms;
  return {
    group,
    update(time, pixel, fogDensity, converge, cloudFade) {
      mu.uTime.value = time;
      mu.uPixel.value = pixel;
      mu.uConverge.value = converge;
      mu.uIntensity.value = ISLAND_LOOK.motes;
      mu.uFogDensity.value = fogDensity;
      for (const [mesh, k] of [
        [mist, ISLAND_LOOK.mist],
        [clouds, ISLAND_LOOK.clouds * cloudFade],
      ]) {
        const u = mesh.material.uniforms;
        u.uTime.value = time;
        u.uIntensity.value = k;
        u.uFogDensity.value = fogDensity;
      }
    },
    dispose() {
      for (const o of [motes, mist, clouds]) {
        o.geometry.dispose();
        o.material.dispose();
      }
    },
  };
}
