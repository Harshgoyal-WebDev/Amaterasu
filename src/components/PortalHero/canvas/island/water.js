import * as THREE from "three";
import { ISLAND, ISLAND_LOOK } from "../../config";
import { getNoiseTexture } from "../noiseTexture";
import { ISLAND_MOON_DIR } from "../Lighting";
import { island } from "../journey/journeyPath";
import { MAX_GLOWS, islandUniforms } from "./islandMaterials";
import { createPlanarReflection } from "./planarReflection";
import { SHORE_RANGE, buildShoreTexture, buildWaterGeometry, waterBounds } from "./terrain";

/**
 * The stream: dark, slowly flowing water down the middle of the island.
 *   - shoreline + depth from the terrain's heights (8-bit texture), so the
 *     water meets the rocky banks irregularly, shallow and clear at the edge;
 *   - a low-res planar reflection of the island (doors, portal, spires, sky),
 *     broken up by ripples drifting downstream and streaked vertically;
 *   - the doors' and portal's violet light pooling on the surface, glints of
 *     the key light, fog.
 */
const vertex = /* glsl */ `
uniform mat4 uTextureMatrix;
varying vec3 vWorld;
varying vec4 vReflCoord;
#include <fog_pars_vertex>
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vReflCoord = uTextureMatrix * w;
  vec4 mvPosition = viewMatrix * w;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const fragment = /* glsl */ `
uniform sampler2D tNoise;
uniform sampler2D tShore;
uniform sampler2D tReflection;
uniform float uHasReflection;
uniform vec2  uTexel;
uniform vec4  uBounds;      // x0, x1, u0, u1
uniform float uShoreRange;
uniform float uZ0;
uniform float uTime;
uniform float uFlow;
uniform float uStrength;
uniform vec3  uDeep;
uniform vec3  uKeyDir;
uniform vec3  uKeyColor;
uniform vec3  uUnderColor;
uniform vec3  uCausticColor;
uniform vec3  uGlowPos[${MAX_GLOWS}];
uniform vec3  uGlowColor[${MAX_GLOWS}];
uniform float uGlowRadius[${MAX_GLOWS}];
varying vec3 vWorld;
varying vec4 vReflCoord;
#include <fog_pars_fragment>

void main() {
  float u = uZ0 - vWorld.z;
  vec2 suv = vec2((vWorld.x - uBounds.x) / (uBounds.y - uBounds.x), (u - uBounds.z) / (uBounds.w - uBounds.z));
  float ground = (texture2D(tShore, suv).r * 2.0 - 1.0) * uShoreRange;
  float depth = -ground;
  float mask = smoothstep(0.0, 0.06, depth) * smoothstep(uBounds.z, uBounds.z + 14.0, u); // (it fades in where it begins)
  if (mask < 0.003) discard;

  // ripples drifting downstream (towards the portal: -z), two scales
  vec2 xz = vWorld.xz;
  float t = uTime * uFlow;
  vec2 q1 = xz * vec2(0.22, 0.09) + vec2(0.0, t * 0.09);
  vec2 q2 = xz * vec2(0.6, 0.31) + vec2(t * 0.02, t * 0.27);
  float e = 0.01;
  float h1 = texture2D(tNoise, q1).b;
  float h2 = texture2D(tNoise, q2).a;
  vec2 grad = vec2(texture2D(tNoise, q1 + vec2(e, 0.0)).b - h1, texture2D(tNoise, q1 + vec2(0.0, e)).b - h1) / e * 0.012
            + vec2(texture2D(tNoise, q2 + vec2(e, 0.0)).a - h2, texture2D(tNoise, q2 + vec2(0.0, e)).a - h2) / e * 0.006;
  grad *= 0.6 + 0.6 * smoothstep(0.0, 0.5, depth); // calmer in the shallows
  vec3 N = normalize(vec3(-grad.x, 1.0, -grad.y));

  vec3 V = normalize(cameraPosition - vWorld);
  float ndv = max(dot(N, V), 0.0);
  float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
  float rough = smoothstep(0.35, 0.8, texture2D(tNoise, xz * 0.03 + 0.4).r);

  vec3 refl = vec3(0.0);
  if (uHasReflection > 0.5) {
    vec2 ruv = vReflCoord.xy / vReflCoord.w + N.xz * (0.07 + rough * 0.04);
    float dist = length(vWorld - cameraPosition);
    vec2 o = uTexel * (1.2 + 2.0 * clamp(dist / 40.0, 0.0, 1.0)) * (1.0 + rough * 1.5);
    vec2 sy = vec2(o.x * 0.5, o.y * 2.6);
    refl = texture2D(tReflection, ruv).rgb * 0.34
         + texture2D(tReflection, ruv + sy).rgb * 0.2
         + texture2D(tReflection, ruv - sy).rgb * 0.2
         + texture2D(tReflection, ruv + sy * 2.3).rgb * 0.13
         + texture2D(tReflection, ruv - sy * 2.3).rgb * 0.13;
    refl *= 1.0 - rough * 0.35;
  }

  vec3 col = uDeep * (0.6 + 0.4 * smoothstep(0.0, 0.8, depth));
  col += refl * mix(0.35, 1.0, fres) * 1.15 * uStrength;

  // violet light from the doors and the portal, pooling on the water
  for (int i = 0; i < ${MAX_GLOWS}; i++) {
    vec3 L = uGlowPos[i] - vWorld;
    float d = length(L);
    float r = uGlowRadius[i];
    float att = 1.0 / (1.0 + d * d / (r * r)) * (1.0 - smoothstep(r * 2.5, r * 5.0, d));
    col += uGlowColor[i] * att * 0.05 * (0.7 + 0.6 * h2);
  }
  // glints of the key light on the ripples
  vec3 H = normalize(uKeyDir + V);
  float glint = pow(max(dot(N, H), 0.0), 260.0) * smoothstep(0.55, 0.8, texture2D(tNoise, xz * 1.3 + vec2(0.0, t * 0.2)).a);
  col += uKeyColor * glint * 2.2;
  // a faint lighter line where it laps the shore
  col += uKeyColor * 0.025 * smoothstep(0.02, 0.07, depth) * (1.0 - smoothstep(0.07, 0.2, depth));

  float alpha = mask * mix(0.55, 0.97, smoothstep(0.0, 0.35, depth));
  if (!gl_FrontFacing) {
    // seen from below: a dark, mirror-like ceiling, with a bright rippling window
    // straight above where the sky's light comes through (Snell's window)
    float up = clamp(-V.y, 0.0, 1.0);
    float window = smoothstep(0.5, 0.85, up);
    float ripple = 0.6 + 0.8 * h2 + 0.6 * h1;
    col = uUnderColor * (0.7 + 0.5 * ripple) + (uCausticColor * 0.5 + vec3(0.08)) * window * ripple;
    for (int i = 0; i < ${MAX_GLOWS}; i++) {
      float d = length(uGlowPos[i] - vWorld);
      col += uGlowColor[i] * 0.06 / (1.0 + d * d / (uGlowRadius[i] * uGlowRadius[i]));
    }
    alpha = mask * 0.92;
  }
  gl_FragColor = vec4(col, alpha);
  #include <fog_fragment>
}
`;

export function createStream() {
  const shore = buildShoreTexture();
  const geometry = buildWaterGeometry();
  const reflection = createPlanarReflection(ISLAND.layer);
  const [x0, x1] = waterBounds.x;
  const [u0, u1] = waterBounds.u;
  const uniforms = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    tNoise: { value: getNoiseTexture() },
    tShore: { value: shore },
    tReflection: { value: reflection.texture },
    uHasReflection: { value: 0 },
    uTexel: { value: reflection.texel },
    uTextureMatrix: { value: reflection.textureMatrix },
    uBounds: { value: new THREE.Vector4(x0, x1, u0, u1) },
    uShoreRange: { value: SHORE_RANGE },
    uZ0: { value: island.z0 },
    uTime: { value: 0 },
    uFlow: { value: ISLAND_LOOK.flow },
    uStrength: { value: ISLAND_LOOK.water },
    uDeep: { value: new THREE.Color(ISLAND_LOOK.waterColor) },
    uKeyDir: { value: ISLAND_MOON_DIR },
    uKeyColor: { value: new THREE.Color(ISLAND_LOOK.moonColor) },
    uUnderColor: { value: new THREE.Color(ISLAND_LOOK.underwaterColor) },
    uCausticColor: { value: new THREE.Color(ISLAND_LOOK.causticColor) },
    uGlowPos: islandUniforms.uGlowPos,
    uGlowColor: islandUniforms.uGlowColor,
    uGlowRadius: islandUniforms.uGlowRadius,
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide, // (seen from below too: the camera dives in at the end)
    fog: true,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 1;

  return {
    mesh,
    update({ gl, scene, camera, size }, time, reflectionScale, reflect) {
      uniforms.uTime.value = time;
      uniforms.uFlow.value = ISLAND_LOOK.flow;
      uniforms.uStrength.value = ISLAND_LOOK.water;
      uniforms.uDeep.value.set(ISLAND_LOOK.waterColor);
      uniforms.uKeyColor.value.set(ISLAND_LOOK.moonColor);
      uniforms.uUnderColor.value.set(ISLAND_LOOK.underwaterColor).multiplyScalar(1.6);
      uniforms.uCausticColor.value.set(ISLAND_LOOK.causticColor);
      const rendered = reflect && reflection.render(gl, scene, camera, size, island.water, reflectionScale, mesh);
      uniforms.uHasReflection.value = rendered ? 1 : 0;
    },
    dispose() {
      shore.dispose();
      geometry.dispose();
      material.dispose();
      reflection.dispose();
    },
  };
}
