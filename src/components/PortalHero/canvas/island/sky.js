import * as THREE from "three";
import { ISLAND_LOOK, PLANET } from "../../config";
import { getNoiseTexture } from "../noiseTexture";

/**
 * The island's sky: a dome of directions drawn first (no depth test) around
 * whichever camera renders it — the view, or the stream's mirror. Deep black
 * overhead, a violet glow along the horizon (strongest towards the far end
 * of the island), a nebula band, stars, and a huge planet low on the right
 * whose thin lit crescent faces the island's key light.
 *
 * It replaces the tunnel's nebula additively (each fades as the other rises).
 */
const vertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
}
`;

const fragment = /* glsl */ `
uniform sampler2D tNoise;
uniform float uTime;
uniform float uFade;
uniform float uIntensity;
uniform vec3  uZenith;
uniform vec3  uHorizon;
uniform vec3  uGlow;
uniform float uNebula;
uniform float uStars;
uniform float uPlanet;
uniform vec3  uPlanetDir;
uniform float uPlanetSize;
uniform vec3  uPlanetLight;
uniform vec3  uPlanetAxis;
uniform vec3  uPlanetA;
uniform vec3  uPlanetB;
uniform vec3  uPlanetC;
uniform float uPlanetBands;
uniform float uPlanetTurb;
uniform float uPlanetSpin;
uniform vec3  uAtmo;
uniform float uAtmoK;
uniform float uPlanetHalo;
uniform float uRings;
uniform float uRingIn;
uniform float uRingOut;
uniform vec3  uRingColor;
varying vec3 vDir;

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float clouds(vec3 d, float scale, vec2 drift) {
  vec3 w = pow(abs(d), vec3(4.0));
  w /= w.x + w.y + w.z;
  vec4 a = texture2D(tNoise, d.yz * scale + drift);
  vec4 b = texture2D(tNoise, d.xz * scale + drift);
  vec4 c = texture2D(tNoise, d.xy * scale + drift);
  vec4 n = a * w.x + b * w.y + c * w.z;
  return n.r * 0.6 + n.b * 0.4;
}
float stars(vec3 d, float scale, float density) {
  vec3 p = d * scale;
  vec3 cell = floor(p);
  vec3 f = fract(p) - 0.5;
  float h = hash13(cell);
  if (h > density) return 0.0;
  vec3 o = (vec3(hash13(cell + 1.7), hash13(cell + 4.3), hash13(cell + 8.9)) - 0.5) * 0.6;
  float r = length(f - o);
  float size = 0.16 + 0.14 * hash13(cell + 2.1);
  float twinkle = 0.65 + 0.35 * sin(uTime * (0.6 + h * 9.0) + h * 70.0);
  return smoothstep(size, 0.0, r) * twinkle * (0.35 + 0.65 * h / density);
}

void main() {
  vec3 d = normalize(vDir);
  float up = d.y;
  // gradient: horizon glow, deeper overhead; below the horizon the void the island floats in
  float far = pow(max(dot(normalize(vec3(d.x * 0.6, 0.0, d.z) + vec3(0.0, 0.0, -1e-4)), vec3(0.0, 0.0, -1.0)), 0.0), 2.0);
  vec3 col = mix(uHorizon, uZenith, smoothstep(-0.02, 0.55, up));
  col = mix(col, uZenith * 0.6, smoothstep(0.0, -0.5, up));
  float band = exp(-abs(up - 0.015) / (0.05 + 0.05 * far));
  col += uGlow * band * (0.06 + 0.22 * far);

  // the nebula: a slow band across the sky, and clouds below the horizon
  vec2 drift = vec2(uTime * 0.0015, uTime * 0.001);
  float c1 = clouds(d, 0.55, drift);
  float c2 = clouds(d * 1.7 + 0.3, 1.1, -drift * 1.4);
  vec3 bandAxis = normalize(vec3(0.35, 0.8, 0.45));
  float nb = exp(-pow(dot(d, bandAxis) / 0.32, 2.0));
  // (and a deep sea of it below: the void the island floats in, the way the fall comes out)
  float neb = smoothstep(0.38, 0.85, c1 * 0.7 + c2 * 0.3) * (nb * 0.85 + 0.65 * smoothstep(0.05, -0.45, up));
  col += mix(uHorizon * 1.4, uGlow * 0.55, smoothstep(0.55, 0.9, c2)) * neb * uNebula;

  // stars (dimmed by the nebula's dust and towards the glowing horizon)
  float st = stars(d, 170.0, 0.08) + stars(d, 330.0, 0.05) * 0.6;
  col += vec3(0.85, 0.8, 1.0) * st * uStars * (1.0 - neb * 0.6) * smoothstep(-0.05, 0.2, up);

  // ---- the planet: a real sphere (ray-traced, at "infinity"), banded clouds,
  // a soft terminator, an atmosphere lit from the side, and tilted rings that
  // pass in front of it and catch its shadow
  vec3 C = uPlanetDir;
  float R = sin(uPlanetSize);
  float b = dot(d, C);
  float h = b * b - (1.0 - R * R);
  float tS = (h > 0.0 && b > 0.0) ? b - sqrt(h) : 1e9;
  vec3 L = uPlanetLight;
  vec3 ax = uPlanetAxis;
  // the rings' plane (through the centre, square to the axis)
  float dn = dot(d, ax);
  float tR = abs(dn) > 1e-5 ? dot(C, ax) / dn : -1.0;
  vec3 pr = d * tR - C;
  float rr = length(pr) / R;
  float ringD = 0.0;
  vec3 ringCol = vec3(0.0);
  if (tR > 0.0 && rr > uRingIn && rr < uRingOut && uRings > 0.0) {
    float r01 = (rr - uRingIn) / (uRingOut - uRingIn);
    float grooves = texture2D(tNoise, vec2(r01 * 2.3 + 0.17, 0.31)).r * 0.6 + texture2D(tNoise, vec2(r01 * 7.1, 0.73)).b * 0.4;
    ringD = smoothstep(0.22, 0.7, grooves) * smoothstep(0.0, 0.06, r01) * (1.0 - smoothstep(0.82, 1.0, r01));
    ringD *= 0.55 + 0.45 * smoothstep(0.3, 0.6, r01); // denser outer band, a gap within
    // the planet's shadow across the rings
    float sb = dot(pr, L);
    float shadow = (sb < 0.0 && sb * sb - (dot(pr, pr) - R * R) > 0.0) ? 1.0 : 0.0;
    float lit = 0.25 + 0.75 * clamp(dot(ax, L) * sign(dot(ax, -d)) * 0.5 + 0.6, 0.0, 1.0);
    ringCol = uRingColor * lit * (1.0 - 0.92 * shadow) * (0.7 + 0.6 * grooves);
    ringD *= uRings;
  }
  vec3 planetCol = vec3(0.0);
  float planetA = 0.0;
  if (tS < 1e8) {
    vec3 n = normalize(d * tS - C);
    float ndl = dot(n, L);
    // clouds: latitude bands, stirred and drifting with the spin
    vec3 e1 = normalize(cross(ax, vec3(0.13, 0.27, 0.95)));
    vec3 e2 = cross(ax, e1);
    float lat = dot(n, ax);
    float lon = atan(dot(n, e2), dot(n, e1)) / 6.2831853 + uTime * uPlanetSpin;
    float swirl = (texture2D(tNoise, vec2(lon * 1.7, lat * 2.2 + 0.31)).g - 0.5) * uPlanetTurb;
    float bands = texture2D(tNoise, vec2(lon * 0.35 + swirl * 0.25, lat * 1.6 * uPlanetBands + swirl * 0.6)).r;
    float fine = texture2D(tNoise, vec2(lon * 2.4 + swirl, lat * 7.0 * uPlanetBands + swirl * 1.5)).b;
    vec3 surf = mix(uPlanetA, uPlanetB, smoothstep(0.32, 0.72, bands));
    surf = mix(surf, uPlanetC, smoothstep(0.6, 0.88, fine) * 0.55);
    surf *= 0.85 + 0.3 * fine;
    // light: a soft terminator, a hint of colour along it, a night side almost black
    float day = smoothstep(-0.12, 0.3, ndl);
    vec3 litCol = surf * (0.015 + 1.2 * day * (0.3 + 0.7 * max(ndl, 0.0)));
    litCol += uAtmo * exp(-pow((ndl - 0.02) / 0.13, 2.0)) * 0.18 * uAtmoK;
    // the atmosphere: thicker at the limb, glowing on the lit side
    float limb = pow(1.0 - max(dot(n, -d), 0.0), 2.5);
    litCol += uAtmo * limb * uAtmoK * (0.04 + 1.1 * smoothstep(-0.3, 0.7, ndl));
    // the rings' shadow on the planet
    vec3 sp = n * R; // surface point relative to the centre
    float tl = abs(dot(L, ax)) > 1e-4 ? -dot(sp, ax) / dot(L, ax) : -1.0;
    if (tl > 0.0) {
      float sr = length(sp + L * tl) / R;
      if (sr > uRingIn && sr < uRingOut) litCol *= 1.0 - 0.6 * uRings * smoothstep(0.0, 0.1, (sr - uRingIn) / (uRingOut - uRingIn));
    }
    planetCol = litCol;
    planetA = clamp(h / (2.0 * R * 0.0016), 0.0, 1.0); // anti-aliased limb
  } else {
    // a soft halo beyond the lit limb
    float sinA = sqrt(max(1.0 - b * b, 0.0));
    float outside = max(sinA - R, 0.0) / R;
    vec3 side = normalize(d - C * b + 1e-5);
    float litSide = smoothstep(-0.2, 0.8, dot(side, L));
    col += uAtmo * (exp(-outside / 0.035) * 0.7 + exp(-outside / 0.25) * 0.08) * litSide * uPlanetHalo * uPlanet * step(0.0, b);
  }
  // compose: rings behind the planet, the planet, rings in front of it
  bool ringFront = tR > 0.0 && tR < tS;
  if (!ringFront) col = mix(col, ringCol * uPlanet, ringD * (1.0 - planetA));
  col = mix(col, planetCol * uPlanet, planetA);
  if (ringFront) col = mix(col, ringCol * uPlanet, ringD);

  gl_FragColor = vec4(col * uIntensity * uFade, 1.0);
}
`;

const DEG = Math.PI / 180;
const tx = new THREE.Vector3();
const ty = new THREE.Vector3();
const toViewer = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** Planet placement, phase and rings from the live PLANET values. */
function syncPlanet(u) {
  const P = PLANET;
  const az = P.azimuth * DEG;
  const el = P.elevation * DEG;
  const dir = u.uPlanetDir.value.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
  tx.crossVectors(dir, UP).normalize();
  ty.crossVectors(tx, dir).normalize();
  toViewer.copy(dir).negate();
  // the light: 0 = lit full-face, 1 = from behind (a thin crescent); roll = which side
  const th = P.phase * Math.PI;
  const roll = P.lightRoll * DEG;
  u.uPlanetLight.value
    .copy(toViewer)
    .multiplyScalar(Math.cos(th))
    .addScaledVector(tx, Math.sin(th) * Math.cos(roll))
    .addScaledVector(ty, Math.sin(th) * Math.sin(roll))
    .normalize();
  // the spin axis (the rings lie square to it): tipped towards us, rolled on screen
  const tilt = P.ringTilt * DEG;
  const rr = P.ringRoll * DEG;
  u.uPlanetAxis.value
    .copy(ty)
    .multiplyScalar(Math.cos(rr))
    .addScaledVector(tx, Math.sin(rr))
    .multiplyScalar(Math.cos(tilt))
    .addScaledVector(toViewer, Math.sin(tilt))
    .normalize();
  u.uPlanetSize.value = P.size;
  u.uPlanetA.value.set(P.colorA);
  u.uPlanetB.value.set(P.colorB);
  u.uPlanetC.value.set(P.colorC);
  u.uPlanetBands.value = P.bands;
  u.uPlanetTurb.value = P.turbulence;
  u.uPlanetSpin.value = P.spin;
  u.uAtmo.value.set(P.atmosphereColor);
  u.uAtmoK.value = P.atmosphere;
  u.uPlanetHalo.value = P.halo;
  u.uRings.value = P.rings;
  u.uRingIn.value = P.ringInner;
  u.uRingOut.value = Math.max(P.ringOuter, P.ringInner + 0.05);
  u.uRingColor.value.set(P.ringColor);
}

export function createIslandSky() {
  const geometry = new THREE.SphereGeometry(600, 64, 32); // (inside the island's far plane)
  const u = {
    tNoise: { value: getNoiseTexture() },
    uTime: { value: 0 },
    uFade: { value: 0 },
    uIntensity: { value: ISLAND_LOOK.sky },
    uZenith: { value: new THREE.Color(ISLAND_LOOK.skyZenith) },
    uHorizon: { value: new THREE.Color(ISLAND_LOOK.skyHorizon) },
    uGlow: { value: new THREE.Color(ISLAND_LOOK.skyGlow) },
    uNebula: { value: ISLAND_LOOK.nebula },
    uStars: { value: ISLAND_LOOK.stars },
    uPlanet: { value: ISLAND_LOOK.planet },
    uPlanetDir: { value: new THREE.Vector3() },
    uPlanetSize: { value: 0.17 },
    uPlanetLight: { value: new THREE.Vector3() },
    uPlanetAxis: { value: new THREE.Vector3() },
    uPlanetA: { value: new THREE.Color() },
    uPlanetB: { value: new THREE.Color() },
    uPlanetC: { value: new THREE.Color() },
    uPlanetBands: { value: 1 },
    uPlanetTurb: { value: 0.6 },
    uPlanetSpin: { value: 0.002 },
    uAtmo: { value: new THREE.Color() },
    uAtmoK: { value: 1 },
    uPlanetHalo: { value: 1 },
    uRings: { value: 1 },
    uRingIn: { value: 1.4 },
    uRingOut: { value: 2.3 },
    uRingColor: { value: new THREE.Color() },
  };
  const material = new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: vertex,
    fragmentShader: fragment,
    side: THREE.BackSide,
    // drawn first, behind everything; added onto the fading tunnel nebula
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    fog: false,
    toneMapped: false,
  });
  return {
    geometry,
    material,
    sync(time, fade) {
      u.uTime.value = time;
      u.uFade.value = fade;
      u.uIntensity.value = ISLAND_LOOK.sky;
      u.uZenith.value.set(ISLAND_LOOK.skyZenith);
      u.uHorizon.value.set(ISLAND_LOOK.skyHorizon);
      u.uGlow.value.set(ISLAND_LOOK.skyGlow);
      u.uNebula.value = ISLAND_LOOK.nebula;
      u.uStars.value = ISLAND_LOOK.stars;
      u.uPlanet.value = ISLAND_LOOK.planet;
      syncPlanet(u);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
