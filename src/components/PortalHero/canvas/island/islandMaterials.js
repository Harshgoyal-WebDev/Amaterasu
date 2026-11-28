import * as THREE from "three";
import { getNoiseTexture } from "../noiseTexture";

/**
 * Shared shading for the island's stone (terrain, spires, rocks):
 *
 *  - Glow sources: the doors and the contact portal light the ground, banks
 *    and rocks around them — analytic violet point lights evaluated only in
 *    these materials (no real lights → nothing else pays for them, and no
 *    recompiles as they fade).
 *  - Detail (terrain): fine world-space relief and colour variation from the
 *    shared noise texture, and darker, glossier wet stone near the water.
 *
 * Everything else is three's own physical shader (lights, fog, tone mapping).
 */
export const MAX_GLOWS = 6;

export const islandUniforms = {
  tIslandNoise: { value: null },
  uGlowPos: { value: Array.from({ length: MAX_GLOWS }, () => new THREE.Vector3(0, -1e4, 0)) },
  uGlowColor: { value: Array.from({ length: MAX_GLOWS }, () => new THREE.Vector3()) },
  uGlowRadius: { value: new Array(MAX_GLOWS).fill(1) },
  uWaterLevel: { value: 0 },
  uIslandTime: { value: 0 },
  uCaustics: { value: 1 },
  uCausticColor: { value: new THREE.Color() },
};

const vertexHead = /* glsl */ `
varying vec3 vIslandWorld;
`;
const vertexBody = /* glsl */ `
#include <project_vertex>
{
  vec4 ip = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    ip = instanceMatrix * ip;
  #endif
  vIslandWorld = (modelMatrix * ip).xyz;
}
`;

const fragmentHead = /* glsl */ `
uniform sampler2D tIslandNoise;
uniform vec3  uGlowPos[${MAX_GLOWS}];
uniform vec3  uGlowColor[${MAX_GLOWS}];
uniform float uGlowRadius[${MAX_GLOWS}];
uniform float uWaterLevel;
uniform float uIslandTime;
uniform float uCaustics;
uniform vec3  uCausticColor;
varying vec3 vIslandWorld;
`;

const detailBody = /* glsl */ `
#include <normal_fragment_maps>
#ifdef ISLAND_TERRAIN
{
  vec3 w = vIslandWorld;
  float broad = texture2D(tIslandNoise, w.xz * 0.013).r;
  float mid = texture2D(tIslandNoise, w.xz * 0.07 + 0.31).b;
  float fine = texture2D(tIslandNoise, w.xz * 0.2).r * 0.6 + texture2D(tIslandNoise, w.xz * 0.47 + 0.2).b * 0.4;
  float vein = texture2D(tIslandNoise, w.xz * 0.021 + 0.7).g;
  diffuseColor.rgb *= 0.7 + 0.5 * broad + 0.25 * (mid - 0.5);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.15, 0.95, 1.35), smoothstep(0.6, 0.9, vein) * 0.5);
  // wet, darker, glossier stone just above the water
  float above = w.y - uWaterLevel;
  float wet = 1.0 - smoothstep(0.0, 1.3, above);
  diffuseColor.rgb *= 1.0 - wet * 0.5;
  roughnessFactor = mix(roughnessFactor, 0.45, wet);
  roughnessFactor *= 0.85 + 0.3 * mid;
  // fine relief
  vec3 sx = dFdx(-vViewPosition);
  vec3 sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, normal);
  vec3 r2 = cross(normal, sx);
  float det = dot(sx, r1);
  float relief = fine * 0.6 + mid * 0.4;
  float near = 1.0 - smoothstep(6.0, 30.0, length(vViewPosition)); // (no sub-pixel glitter far away)
  vec2 dh = vec2(dFdx(relief), dFdy(relief)) * 0.3 * near;
  vec3 bumped = abs(det) * normal - sign(det) * (dh.x * r1 + dh.y * r2);
  if (dot(bumped, bumped) > 1e-12) normal = normalize(bumped);
}
#endif
#ifdef ISLAND_ROCK
{
  // tri-planar detail for upright rock (spires, the underside): grain, streaks, relief
  vec3 w = vIslandWorld;
  vec3 nA = abs(inverseTransformDirection(normal, viewMatrix));
  vec3 bw = pow(nA, vec3(4.0));
  bw /= bw.x + bw.y + bw.z;
  float fine = texture2D(tIslandNoise, w.yz * 0.3).r * bw.x + texture2D(tIslandNoise, w.xz * 0.3).r * bw.y + texture2D(tIslandNoise, w.xy * 0.3).r * bw.z;
  float broad = texture2D(tIslandNoise, w.yz * 0.05).r * bw.x + texture2D(tIslandNoise, w.xz * 0.05).r * bw.y + texture2D(tIslandNoise, w.xy * 0.05).r * bw.z;
  float streak = texture2D(tIslandNoise, vec2((w.x + w.z) * 0.12, w.y * 0.015)).g;
  diffuseColor.rgb *= (0.6 + 0.7 * broad) * (1.0 - smoothstep(0.55, 0.9, streak) * 0.4);
  roughnessFactor *= 0.75 + 0.5 * broad;
  vec3 sx = dFdx(-vViewPosition);
  vec3 sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, normal);
  vec3 r2 = cross(normal, sx);
  float det = dot(sx, r1);
  float near = 1.0 - smoothstep(8.0, 45.0, length(vViewPosition));
  vec2 dh = vec2(dFdx(fine), dFdy(fine)) * 0.3 * near;
  vec3 bumped = abs(det) * normal - sign(det) * (dh.x * r1 + dh.y * r2);
  if (dot(bumped, bumped) > 1e-12) normal = normalize(bumped);
}
#endif
// degenerate (zero-area) facets give a NaN normal; one NaN pixel turns into a black square once bloomed
if (any(isnan(normal))) normal = vec3(0.0, 0.0, 1.0);
`;

const glowBody = /* glsl */ `
#include <lights_fragment_end>
{
  vec3 nW = inverseTransformDirection(normal, viewMatrix);
  vec3 glow = vec3(0.0);
  for (int i = 0; i < ${MAX_GLOWS}; i++) {
    vec3 L = uGlowPos[i] - vIslandWorld;
    float d = length(L);
    float r = uGlowRadius[i];
    float att = 1.0 / (1.0 + d * d / (r * r)) * (1.0 - smoothstep(r * 2.5, r * 5.0, d));
    float ndl = max(dot(nW, L / max(d, 1e-3)), 0.0) * 0.8 + 0.2;
    glow += uGlowColor[i] * att * ndl;
  }
  reflectedLight.directDiffuse += diffuseColor.rgb * glow;
  // under the water: rippling caustic light on the stone, fading with depth
  float below = uWaterLevel - vIslandWorld.y;
  if (below > 0.0 && uCaustics > 0.0) {
    vec2 cp = vIslandWorld.xz * 0.32;
    float c1 = texture2D(tIslandNoise, cp + vec2(uIslandTime * 0.03, uIslandTime * 0.021)).g;
    float c2 = texture2D(tIslandNoise, cp * 1.31 + vec2(-uIslandTime * 0.024, uIslandTime * 0.033) + 0.5).g;
    float caustic = pow(min(c1, c2), 2.5) * 6.0;
    float facing = clamp(nW.y * 0.8 + 0.2, 0.0, 1.0);
    reflectedLight.directDiffuse += diffuseColor.rgb * uCausticColor * caustic * uCaustics * facing * exp(-below * 0.07) * smoothstep(0.0, 0.4, below);
  }
  reflectedLight.directSpecular += glow * 0.08 * (1.0 - roughnessFactor);
}
`;

/** Patch an island stone material (idempotent). `terrain`: ground detail; `rock`: upright rock detail. */
export function patchIslandMaterial(material, { terrain = false, rock = false } = {}) {
  if (material.userData.island) return material;
  material.userData.island = true;
  islandUniforms.tIslandNoise.value ??= getNoiseTexture();
  if (terrain) material.defines = { ...material.defines, ISLAND_TERRAIN: "" };
  if (rock) material.defines = { ...material.defines, ISLAND_ROCK: "" };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, islandUniforms);
    shader.vertexShader = vertexHead + shader.vertexShader.replace("#include <project_vertex>", vertexBody);
    shader.fragmentShader =
      fragmentHead +
      shader.fragmentShader.replace("#include <normal_fragment_maps>", detailBody).replace("#include <lights_fragment_end>", glowBody);
  };
  material.customProgramCacheKey = () => (terrain ? "island-terrain" : rock ? "island-rock" : "island-stone");
  material.needsUpdate = true;
  return material;
}
