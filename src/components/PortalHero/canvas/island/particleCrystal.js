import * as THREE from "three";
import { GPUComputationRenderer } from "three/examples/jsm/misc/GPUComputationRenderer.js";
import { CRYSTAL, ISLAND } from "../../config";
import { pointer } from "../../hooks/usePointer";
import { pointerRay } from "../pointerRay";
import { island } from "../journey/journeyPath";
import { crystalAnchor, mulberry } from "./islandShape";

/**
 * The end of the journey: a single cube made of particles, floating in the
 * pond under the water — its whole volume filled with glowing particles drawn
 * like the hero's web round the gate (a little denser on its faces and edges,
 * so it reads as a cube). Only seen once under the water.
 *
 * GPU-simulated (GPUComputationRenderer, ping-pong position / velocity
 * textures): each particle springs back towards its place in the (slowly
 * turning, breathing) crystal and drifts on a flow field. The cursor — or a
 * finger — pushes particles away, swirls them round its ray like a vortex and
 * drags them along with its motion, so stirring the crystal feels like moving
 * a hand through a fluid; it reforms when left alone. Stirred particles glow.
 */

/* ---------------- the shape: a single cube (local, metres, centred) ---------------- */
function cubeShape(count, seed) {
  const rnd = mulberry(seed);
  const half = ISLAND.crystal.cube / 2;
  // tipped a little, so it reads as a solid in 3D as it turns
  const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.38, 0.6, 0.22));
  const home = new Float32Array(count * 4);
  const p = new THREE.Vector3();
  const sgn = () => (rnd() < 0.5 ? -1 : 1);
  const u = () => (rnd() * 2 - 1) * half;
  for (let i = 0; i < count; i++) {
    const kind = rnd();
    let w;
    if (kind < 0.76) {
      // filling its whole volume, evenly
      p.set(u(), u(), u());
      w = 0.2 + 0.3 * rnd();
    } else if (kind < 0.93) {
      // a little denser on its 6 faces (it reads as a cube)
      const axis = Math.floor(rnd() * 3);
      const f = sgn() * half;
      const a2 = u();
      const b2 = u();
      p.set(...(axis === 0 ? [f, a2, b2] : axis === 1 ? [a2, f, b2] : [a2, b2, f]));
      w = 0.6;
    } else {
      // and its 12 edges
      const axis = Math.floor(rnd() * 3);
      const c0 = sgn() * half;
      const c1 = sgn() * half;
      const t = u();
      p.set(...(axis === 0 ? [t, c0, c1] : axis === 1 ? [c0, t, c1] : [c0, c1, t]));
      w = 1;
    }
    p.applyQuaternion(tilt);
    home.set([p.x, p.y, p.z, w], i * 4);
  }
  return home;
}

/* ---------------- simulation ---------------- */
const simCommon = /* glsl */ `
uniform float uTime;
uniform float uDelta;
uniform sampler2D tHome;
uniform float uSpin;
uniform float uBreath;
uniform float uScale;
vec3 homeAt(vec2 uv) {
  vec4 h = texture2D(tHome, uv);
  float a = uTime * uSpin;
  float c = cos(a);
  float s = sin(a);
  vec3 p = h.xyz * uScale * (1.0 + uBreath * sin(uTime * 0.6 + h.y * 0.25));
  return vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
}
`;
const velocityShader = /* glsl */ `
${simCommon}
uniform vec3  uRayO;
uniform vec3  uRayD;
uniform vec3  uPointerVel;
uniform float uPointerOn;
uniform float uSpring;
uniform float uDamping;
uniform float uFlow;
uniform float uRadius;
uniform float uPush;
uniform float uSwirl;
uniform float uDrag;
vec3 flow(vec3 p, float t) {
  return vec3(sin(p.y * 1.3 + t) + sin(p.z * 0.7 - t * 0.6),
              sin(p.z * 1.1 + t * 0.8) + sin(p.x * 0.9 - t * 0.5),
              sin(p.x * 1.2 - t * 0.7) + sin(p.y * 0.8 + t));
}
void main() {
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec3 pos = texture2D(texturePosition, uv).xyz;
  vec3 vel = texture2D(textureVelocity, uv).xyz;
  vec3 home = homeAt(uv);
  vec3 f = (home - pos) * uSpring;
  f += flow(pos * 0.45, uTime * 0.35) * uFlow;
  // the cursor: a soft cylinder around its ray — pushes out, swirls round, drags along
  vec3 w = pos - uRayO;
  vec3 c = uRayO + uRayD * max(dot(w, uRayD), 0.0);
  vec3 dv = pos - c;
  float dist = length(dv);
  vec3 dir = dv / max(dist, 1e-3);
  float k = exp(-dist * dist / (uRadius * uRadius)) * uPointerOn;
  f += dir * k * uPush;
  f += cross(uRayD, dir) * k * uSwirl;
  f += uPointerVel * k * uDrag;
  vel += f * uDelta;
  vel *= exp(-uDamping * uDelta);
  gl_FragColor = vec4(vel, 1.0);
}
`;
const positionShader = /* glsl */ `
${simCommon}
void main() {
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 p = texture2D(texturePosition, uv);
  vec3 v = texture2D(textureVelocity, uv).xyz;
  gl_FragColor = vec4(p.xyz + v * uDelta, p.w);
}
`;

/* ---------------- rendering ---------------- */
// (drawn like the hero's particle web round the gate: glowing nodes with a hot
// core and halo, and soft bokeh dust, some ringed — additive, in its palette)
const pointsVertex = /* glsl */ `
uniform sampler2D tPos;
uniform sampler2D tVel;
uniform sampler2D tHome;
uniform float uPixel;
uniform float uSize;
uniform float uHalf;
attribute vec2 aRef;
varying float vW;
varying float vSpeed;
varying float vSeed;
varying float vShade;
varying float vFade;
varying float vNode;
#include <fog_pars_vertex>
void main() {
  vec3 p = texture2D(tPos, aRef).xyz;
  vec3 v = texture2D(tVel, aRef).xyz;
  vec4 h = texture2D(tHome, aRef);
  vW = h.w;
  vSpeed = length(v);
  vSeed = fract(sin(dot(aRef, vec2(12.9898, 78.233))) * 43758.5453);
  vNode = step(0.74, vSeed) + step(0.95, vW) * 0.6; // ~ a quarter are bright nodes (and the edges)
  vShade = clamp(0.5 + 0.5 * dot(p / uHalf, normalize(vec3(-0.3, 0.8, 0.5))), 0.0, 1.0);
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  float dist = max(-mvPosition.z, 0.1);
  float size = uSize * (vNode > 0.5 ? 1.25 + 0.6 * fract(vSeed * 7.0) : 0.6 + 0.9 * fract(vSeed * 13.0));
  gl_PointSize = clamp(size * uPixel / dist, 1.0, 16.0);
  vFade = smoothstep(0.6, 2.5, dist);
  #include <fog_vertex>
}
`;
const pointsFragment = /* glsl */ `
uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uEdgeCol;
uniform vec3 uHot;
uniform float uBright;
uniform float uStir;
uniform float uTime;
uniform float uReveal;
varying float vW;
varying float vSpeed;
varying float vSeed;
varying float vShade;
varying float vFade;
varying float vNode;
#include <fog_pars_fragment>
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float d = dot(c, c);
  if (d > 1.0) discard;
  float isNode = clamp(vNode, 0.0, 1.0);
  float ring = step(0.82, fract(vSeed * 31.0));
  // nodes: a hot core + halo; dust: a soft bokeh disc, some with a bright rim
  float node = exp(-d * 10.0) + exp(-d * 3.2) * 0.32;
  float dust = smoothstep(1.0, 0.7, d) * 0.5 + ring * smoothstep(0.5, 0.82, d) * smoothstep(1.0, 0.86, d) * 0.9;
  float stir = clamp(vSpeed * 0.22 * uStir, 0.0, 1.0);
  vec3 col = mix(mix(uDeep, uMid, vShade), mix(uEdgeCol, uHot, fract(vSeed * 5.0) * 0.6), isNode);
  col = mix(col, uHot, stir * 0.8);
  float twinkle = 0.75 + 0.25 * sin(uTime * (0.7 + vSeed * 2.5) + vSeed * 60.0);
  float bright = mix(0.45, 1.6, isNode) * (1.0 + stir * 1.5) * twinkle * vFade * uReveal * uBright;
  gl_FragColor = vec4(col * mix(dust, node, isNode) * bright, 1.0);
  #ifdef FOG_EXP2
    gl_FragColor.rgb *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth); // (additive: fades in the murk)
  #endif
}
`;
const haloFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
varying vec2 vUv;
void main() {
  float r = length(vUv - 0.5) * 2.0;
  float g = exp(-r * r * 4.0) * 0.6 + exp(-r * 9.0) * 0.4;
  gl_FragColor = vec4(uColor * g * uIntensity * smoothstep(1.0, 0.7, r), 1.0);
}
`;

const centreWorld = new THREE.Vector3();
const localO = new THREE.Vector3();
const localD = new THREE.Vector3();
const closest = new THREE.Vector3();
const lastHit = new THREE.Vector3();
const pointerVel = new THREE.Vector3();
const tmp = new THREE.Vector3();

export function createParticleCrystal(gl, size = 256) {
  const count = size * size;
  island.toWorld(crystalAnchor.x, crystalAnchor.y, crystalAnchor.u, centreWorld);

  const gpu = new GPUComputationRenderer(size, size, gl);
  gpu.setDataType(THREE.HalfFloatType);
  const homeData = cubeShape(count, ISLAND.seed + 911);
  const tHome = new THREE.DataTexture(homeData, size, size, THREE.RGBAFormat, THREE.FloatType);
  tHome.needsUpdate = true;
  const pos0 = gpu.createTexture();
  pos0.image.data.set(homeData);
  const vel0 = gpu.createTexture();
  const posVar = gpu.addVariable("texturePosition", positionShader, pos0);
  const velVar = gpu.addVariable("textureVelocity", velocityShader, vel0);
  gpu.setVariableDependencies(posVar, [posVar, velVar]);
  gpu.setVariableDependencies(velVar, [posVar, velVar]);
  const common = {
    uTime: { value: 0 },
    uDelta: { value: 0.016 },
    tHome: { value: tHome },
    uSpin: { value: CRYSTAL.spin },
    uBreath: { value: CRYSTAL.breath },
    uScale: { value: CRYSTAL.size },
  };
  Object.assign(posVar.material.uniforms, common);
  const vu = velVar.material.uniforms;
  Object.assign(vu, common, {
    uRayO: { value: new THREE.Vector3(0, -1e3, 0) },
    uRayD: { value: new THREE.Vector3(0, 1, 0) },
    uPointerVel: { value: new THREE.Vector3() },
    uPointerOn: { value: 0 },
    uSpring: { value: CRYSTAL.spring },
    uDamping: { value: CRYSTAL.damping },
    uFlow: { value: CRYSTAL.flow },
    uRadius: { value: CRYSTAL.cursorRadius },
    uPush: { value: CRYSTAL.push },
    uSwirl: { value: CRYSTAL.swirl },
    uDrag: { value: CRYSTAL.drag },
  });
  const error = gpu.init();
  if (error) console.warn("Particle crystal:", error);

  // one point per texel
  const refs = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) refs.set([((i % size) + 0.5) / size, (Math.floor(i / size) + 0.5) / size], i * 2);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute("aRef", new THREE.BufferAttribute(refs, 2));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), ISLAND.crystal.height * 1.5);
  const pu = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    uHalf: { value: ISLAND.crystal.cube / 2 },
    uReveal: { value: 0 },
    tPos: { value: null },
    tVel: { value: null },
    tHome: { value: tHome },
    uPixel: { value: 500 },
    uSize: { value: CRYSTAL.particleSize },
    uTime: { value: 0 },
    uDeep: { value: new THREE.Color(CRYSTAL.colorDeep) },
    uMid: { value: new THREE.Color(CRYSTAL.colorMid) },
    uEdgeCol: { value: new THREE.Color(CRYSTAL.colorEdge) },
    uHot: { value: new THREE.Color(CRYSTAL.colorHot) },
    uBright: { value: CRYSTAL.brightness },
    uStir: { value: CRYSTAL.stirGlow },
  };
  const material = new THREE.ShaderMaterial({
    uniforms: pu,
    vertexShader: pointsVertex,
    fragmentShader: pointsFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: true,
  });
  const points = new THREE.Points(geometry, material);
  points.renderOrder = 4;

  const haloGeo = new THREE.PlaneGeometry(1, 1);
  const halo = new THREE.Mesh(
    haloGeo,
    new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(CRYSTAL.colorMid) }, uIntensity: { value: CRYSTAL.halo } },
      vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: haloFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  halo.renderOrder = 3;

  const group = new THREE.Group();
  group.position.copy(centreWorld);
  group.add(halo, points);
  for (const o of [group, points, halo]) o.layers.enable(ISLAND.layer);

  const state = { primed: false, on: 0 };
  return {
    group,
    /** World points its light comes from (on the water and banks). */
    glowPoints: [centreWorld.clone(), centreWorld.clone().add(new THREE.Vector3(0, -crystalAnchor.y + 0.8, 0))],
    update({ camera, size: view, gl: renderer }, time, rawDt, interactive, reveal = 1) {
      pu.uReveal.value = reveal;
      halo.material.uniforms.uIntensity.value = CRYSTAL.halo * reveal;
      const dt = Math.min(Math.max(rawDt, 1 / 240), 1 / 30);
      const C = CRYSTAL;
      group.position.copy(centreWorld);
      group.position.y += Math.sin(time * 0.35) * C.bob;
      group.updateMatrixWorld();
      halo.quaternion.copy(camera.quaternion);
      halo.scale.setScalar(ISLAND.crystal.height * 1.6 * C.size);

      // the cursor's ray in the crystal's frame, and how fast it sweeps across it
      let on = 0;
      if (interactive && pointer.active) {
        const ray = pointerRay(camera);
        localO.copy(ray.origin).sub(group.position);
        localD.copy(ray.direction);
        // the ray's closest point to the crystal's centre: its "hand" position
        closest.copy(localO).addScaledVector(localD, Math.max(-localO.dot(localD), 0));
        if (closest.length() < ISLAND.crystal.height * 1.4 * C.size) on = 1;
        if (state.primed) pointerVel.lerp(tmp.subVectors(closest, lastHit).divideScalar(dt).clampLength(0, 40), 1 - Math.exp(-12 * dt));
        lastHit.copy(closest);
        state.primed = true;
      } else {
        state.primed = false;
        pointerVel.multiplyScalar(Math.exp(-6 * dt));
      }
      state.on += (on - state.on) * (1 - Math.exp(-10 * dt));
      vu.uRayO.value.copy(localO);
      vu.uRayD.value.copy(localD.lengthSq() > 0 ? localD : tmp.set(0, 1, 0));
      vu.uPointerVel.value.copy(pointerVel);
      vu.uPointerOn.value = state.on;
      vu.uSpring.value = C.spring;
      vu.uDamping.value = C.damping;
      vu.uFlow.value = C.flow;
      vu.uRadius.value = C.cursorRadius;
      vu.uPush.value = C.push;
      vu.uSwirl.value = C.swirl;
      vu.uDrag.value = C.drag;
      common.uTime.value = time;
      common.uDelta.value = dt;
      common.uSpin.value = C.spin;
      common.uBreath.value = C.breath;
      common.uScale.value = C.size;
      gpu.compute();

      pu.tPos.value = gpu.getCurrentRenderTarget(posVar).texture;
      pu.tVel.value = gpu.getCurrentRenderTarget(velVar).texture;
      pu.uPixel.value = view.height * renderer.getPixelRatio() * camera.projectionMatrix.elements[5] * 0.5;
      pu.uSize.value = C.particleSize;
      pu.uTime.value = time;
      pu.uDeep.value.set(C.colorDeep);
      pu.uMid.value.set(C.colorMid);
      pu.uEdgeCol.value.set(C.colorEdge);
      pu.uHot.value.set(C.colorHot);
      pu.uBright.value = C.brightness;
      pu.uStir.value = C.stirGlow;
      halo.material.uniforms.uColor.value.set(C.colorMid);

    },
    dispose() {
      gpu.dispose();
      tHome.dispose();
      geometry.dispose();
      material.dispose();
      haloGeo.dispose();
      halo.material.dispose();
    },
  };
}

/* ---------------- the pond under water: drifting plankton, falling light shafts ---------------- */
const planktonVertex = /* glsl */ `
uniform float uTime;
uniform float uPixel;
uniform float uDepth;
attribute float aSeed;
varying float vA;
void main() {
  vec3 p = position;
  // drifting slowly up, wrapping round the pond's depth, wavering as they go
  p.y = position.y + mod(uTime * (0.08 + 0.12 * aSeed) + aSeed * uDepth, uDepth);
  p.x += sin(uTime * 0.3 + aSeed * 30.0) * 0.4;
  p.z += cos(uTime * 0.25 + aSeed * 21.0) * 0.4;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = max(-mv.z, 0.1);
  gl_PointSize = clamp((0.025 + 0.04 * aSeed) * uPixel / dist, 1.0, 5.0);
  vA = smoothstep(0.5, 2.0, dist) * exp(-dist * 0.06) * (0.6 + 0.4 * sin(uTime * 1.3 + aSeed * 50.0));
}
`;
const planktonFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
varying float vA;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float d = dot(c, c);
  if (d > 1.0) discard;
  gl_FragColor = vec4(uColor * exp(-d * 3.0) * vA * uIntensity, 1.0);
}
`;
const shaftVertex = /* glsl */ `
attribute vec4 iShaft; // x, z, width, phase
uniform float uTop;
uniform float uLength;
varying vec2 vUv;
varying float vPhase;
void main() {
  vec3 base = vec3(iShaft.x, uTop, iShaft.y);
  // a vertical ribbon that turns to face the camera (round its own axis)
  vec2 toCam = normalize(cameraPosition.xz - base.xz + 1e-4);
  vec3 right = vec3(-toCam.y, 0.0, toCam.x);
  vec3 p = base + right * position.x * iShaft.z + vec3(0.0, (position.y - 0.5) * uLength, 0.0);
  // (slanted a little, as sunlight is)
  p.x += (0.5 - position.y) * uLength * 0.18;
  vUv = uv;
  vPhase = iShaft.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;
const shaftFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
uniform float uTime;
varying vec2 vUv;
varying float vPhase;
void main() {
  float across = smoothstep(0.0, 0.5, vUv.x) * smoothstep(1.0, 0.5, vUv.x);
  float down = smoothstep(0.0, 0.25, vUv.y) * pow(vUv.y, 1.6) * smoothstep(1.0, 0.78, vUv.y); // brightest just under the surface, soft at both ends
  float flicker = 0.6 + 0.4 * sin(uTime * 0.7 + vPhase * 6.0) * sin(uTime * 0.43 + vPhase * 3.0);
  gl_FragColor = vec4(uColor * across * across * down * flicker * uIntensity, 1.0);
}
`;

export function createPondFx(count = 1800) {
  const rnd = mulberry(ISLAND.seed + 313);
  const R = ISLAND.stream.pool.radius * 0.85; // (across; the oval pond is longer along the stream)
  const RU = ISLAND.stream.pool.along * 0.85;
  const depth = ISLAND.stream.pool.depth;
  const centre = island.toWorld(crystalAnchor.x, 0, crystalAnchor.u);
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * R;
    positions.set([centre.x + Math.cos(a) * r, island.water - depth, centre.z + Math.sin(a) * r * (RU / R)], i * 3);
    seeds[i] = rnd();
  }
  const pg = new THREE.BufferGeometry();
  pg.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  pg.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
  pg.boundingSphere = new THREE.Sphere(centre.clone(), RU + depth);
  const pu = { uTime: { value: 0 }, uPixel: { value: 500 }, uDepth: { value: depth - 0.4 }, uColor: { value: new THREE.Color("#C9B5FF") }, uIntensity: { value: 0 } };
  const plankton = new THREE.Points(
    pg,
    new THREE.ShaderMaterial({ uniforms: pu, vertexShader: planktonVertex, fragmentShader: planktonFragment, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  plankton.renderOrder = 4;

  const SHAFTS = 9;
  const iShaft = new Float32Array(SHAFTS * 4);
  for (let i = 0; i < SHAFTS; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * R * 0.8;
    iShaft.set([centre.x + Math.cos(a) * r, centre.z + Math.sin(a) * r * (RU / R), 1.5 + rnd() * 3, rnd() * 10], i * 4);
  }
  const plane = new THREE.PlaneGeometry(1, 1);
  const sg = new THREE.InstancedBufferGeometry();
  sg.index = plane.index;
  sg.setAttribute("position", plane.attributes.position);
  sg.setAttribute("uv", plane.attributes.uv);
  sg.setAttribute("iShaft", new THREE.InstancedBufferAttribute(iShaft, 4));
  sg.instanceCount = SHAFTS;
  const su = { uTop: { value: island.water - depth * 0.45 }, uLength: { value: depth * 0.9 }, uColor: { value: new THREE.Color() }, uIntensity: { value: 0 }, uTime: { value: 0 } };
  const shafts = new THREE.Mesh(
    sg,
    new THREE.ShaderMaterial({ uniforms: su, vertexShader: shaftVertex, fragmentShader: shaftFragment, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
  );
  shafts.frustumCulled = false;
  shafts.renderOrder = 5;

  const group = new THREE.Group();
  group.add(plankton, shafts);
  return {
    group,
    update(time, pixel, underwater, plankLevel, shaftLevel, causticColor) {
      group.visible = underwater > 0.001;
      if (!group.visible) return;
      pu.uTime.value = time;
      pu.uPixel.value = pixel;
      pu.uIntensity.value = plankLevel * underwater;
      su.uTime.value = time;
      su.uIntensity.value = shaftLevel * underwater * 0.35;
      su.uColor.value.set(causticColor);
    },
    dispose() {
      pg.dispose();
      plankton.material.dispose();
      sg.dispose();
      plane.dispose();
      shafts.material.dispose();
    },
  };
}
