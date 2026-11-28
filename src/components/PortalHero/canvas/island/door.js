import * as THREE from "three";
import { DOOR_GLASS, ISLAND } from "../../config";
import { island } from "../journey/journeyPath";
import { createIceMaps } from "./iceTextures";
import { heroState } from "../../state";
import { patchIslandMaterial } from "./islandMaterials";
import { doorAnchor, fbm } from "./islandShape";

/**
 * A project door: a slab of clear ice-glass with the project's image frozen
 * inside it (three's physical transmission — no glow, no halo), standing on a
 * stepped stone platform. As the camera comes near, the platform rises out
 * of the island and then the door grows up out of it (clipped at the
 * platform's top, so it emerges from inside).
 *
 *   glass   MeshPhysicalMaterial, transmission 1, on a slightly melted,
 *           uneven slab: a crackled-ice normal map bends what is seen
 *           through it into wavy shapes; its roughness map leaves it clear
 *           with frosty white cracks and patches; a studio HDRI gives the
 *           sharp highlights that streak across it. Dispersion is patched to
 *           8 samples across the spectrum (smooth rainbow fringes, not
 *           three's stepped red / green / blue).
 *   image   an unlit plane in the middle of the slab (opaque, so the
 *           transmission pass sees it).
 */
const [W, H, DEPTH] = ISLAND.doors.size;
const INSET = ISLAND.doors.inset;

/* ---- smooth spectral dispersion: 8 refraction samples across a rainbow palette ---- */
const SPECTRAL_LOOP = /* glsl */ `
			transmittance = vec3( 0.0 );
			vec3 spectralWeight = vec3( 0.0 );
			vec3 spectralLight = vec3( 0.0 );
			for ( int i = 0; i < 8; i ++ ) {
				float st = ( float( i ) + 0.5 ) / 8.0; // 0 = red … 1 = violet
				float sIor = ior - halfSpread * 2.0 + halfSpread * 4.0 * st;
				vec3 w = clamp( vec3( 1.6 - abs( st - 0.12 ) * 4.0, 1.4 - abs( st - 0.5 ) * 4.0, 1.6 - abs( st - 0.9 ) * 4.0 ), 0.0, 1.0 );
				vec3 transmissionRay = getVolumeTransmissionRay( n, v, thickness, sIor, modelMatrix );
				vec3 refractedRayExit = position + transmissionRay;
				vec4 ndcPos = projMatrix * viewMatrix * vec4( refractedRayExit, 1.0 );
				vec2 refractionCoords = ( ndcPos.xy / ndcPos.w + 1.0 ) / 2.0;
				vec4 transmissionSample = getTransmissionSample( refractionCoords, roughness, sIor );
				spectralLight += transmissionSample.rgb * w;
				spectralWeight += w;
				transmittedLight.a += transmissionSample.a;
				transmittance += w * diffuseColor * volumeAttenuation( length( transmissionRay ), attenuationColor, attenuationDistance );
			}
			transmittedLight.rgb = spectralLight / spectralWeight;
			transmittance /= spectralWeight;
			transmittedLight.a /= 8.0;
`;
function spectralTransmissionChunk() {
  const chunk = THREE.ShaderChunk.transmission_pars_fragment;
  const start = chunk.indexOf("for ( int i = 0; i < 3; i ++ ) {");
  const endMarker = "transmittedLight.a /= 3.0;";
  const end = chunk.indexOf(endMarker);
  if (start < 0 || end < 0) return chunk; // (three changed: keep its own dispersion)
  return chunk.slice(0, start) + SPECTRAL_LOOP + chunk.slice(end + endMarker.length);
}
let spectralChunk = null;

/* ---- the slab: a rounded block, subdivided, its faces gently melted ---- */
function meltedSlab(width, height, depth, radius) {
  const g = new THREE.BoxGeometry(width, height, depth, 14, 24, 4);
  const p = g.attributes.position;
  const half = new THREE.Vector3(width / 2 - radius, height / 2 - radius, depth / 2 - radius);
  const v = new THREE.Vector3();
  const inner = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    inner.set(THREE.MathUtils.clamp(v.x, -half.x, half.x), THREE.MathUtils.clamp(v.y, -half.y, half.y), THREE.MathUtils.clamp(v.z, -half.z, half.z));
    n.subVectors(v, inner);
    if (n.lengthSq() < 1e-8) n.set(0, 0, Math.sign(v.z) || 1);
    n.normalize();
    v.copy(inner).addScaledVector(n, radius);
    // melt: slow undulations, a little stronger on the big faces
    const melt = fbm(v.x * 0.45 + 3.1, v.y * 0.32 + v.z * 0.6, 3) * 0.055 + fbm(v.x * 1.4, v.y * 1.1 + 7, 2) * 0.012;
    v.addScaledVector(n, melt);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

let slabGeometry = null;
let stepGeometry = null;
let stoneMaterial = null;
let lipMaterial = null;
let imageGeometry = null;
let ice = null;

/** Push the live DOOR_GLASS values into a door's materials. */
function syncGlass(glass, image, hasImage, maps) {
  const G = DOOR_GLASS;
  glass.transmission = G.transmission;
  glass.roughness = G.frost; // × the roughness map: clear ice, frosty cracks
  glass.thickness = G.thickness;
  glass.ior = G.ior;
  glass.dispersion = G.dispersion;
  glass.color.set(G.tint);
  glass.attenuationColor.set(G.attenuationColor);
  glass.attenuationDistance = G.attenuationDistance;
  glass.specularIntensity = G.specular;
  glass.clearcoat = G.clearcoat;
  glass.clearcoatRoughness = G.clearcoatRoughness;
  glass.envMapIntensity = G.reflections;
  glass.normalScale.setScalar(G.iceDistortion);
  glass.clearcoatNormalScale.setScalar(G.iceDistortion * 0.5);
  glass.iridescence = G.iridescence;
  if (maps.normal.repeat.x !== G.iceScale) {
    for (const t of [maps.normal, maps.roughness]) t.repeat.set(G.iceScale, G.iceScale * (H / W));
  }
  if (hasImage) image.color.setScalar(G.imageBrightness);
  image.userData.vignette.value = G.imageVignette;
}

/** `envMap`: the studio HDRI, prefiltered (PMREM). */
export function createDoor(placement, preview, envMap) {
  slabGeometry ??= meltedSlab(W, H, DEPTH, Math.min(0.12, DEPTH * 0.3));
  imageGeometry ??= new THREE.PlaneGeometry(W - INSET * 2, H - INSET * 2);
  ice ??= createIceMaps(512, 17);
  const maps = ice; // (held per door: a dev remount may clear the shared ones)
  spectralChunk ??= spectralTransmissionChunk();

  const glass = new THREE.MeshPhysicalMaterial({
    transmission: 1,
    metalness: 0,
    envMap,
    normalMap: maps.normal,
    roughnessMap: maps.roughness,
    clearcoatNormalMap: maps.normal,
    iridescenceIOR: 1.3,
  });
  glass.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <transmission_pars_fragment>", spectralChunk);
  };
  glass.customProgramCacheKey = () => "door-ice-glass";
  const image = new THREE.MeshBasicMaterial({ map: preview, color: preview ? "#ffffff" : "#1a0d33", side: THREE.DoubleSide });
  // its edges fade into the dark, so it floats in clear glass
  image.userData.vignette = { value: DOOR_GLASS.imageVignette };
  image.onBeforeCompile = (shader) => {
    shader.uniforms.uVignette = image.userData.vignette;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vDoorUv;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvDoorUv = uv;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uVignette;\nvarying vec2 vDoorUv;")
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
  vec2 dq = abs(vDoorUv - 0.5) * 2.0;
  float de = pow(pow(dq.x, 6.0) + pow(dq.y, 6.0), 1.0 / 6.0);
  diffuseColor.rgb *= 1.0 - smoothstep(1.0 - uVignette, 1.0, de);`,
      );
  };
  image.customProgramCacheKey = () => "door-image";
  syncGlass(glass, image, !!preview, maps);

  const slab = new THREE.Mesh(slabGeometry, glass);
  slab.position.y = H / 2;
  slab.userData.door = placement.index;
  const picture = new THREE.Mesh(imageGeometry, image);
  picture.position.y = H / 2;
  // whatever of the door is still inside its platform is cut away (it rises out of the top)
  const clip = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  glass.clippingPlanes = [clip];
  image.clippingPlanes = [clip];

  // the door itself (leaning a touch, its own size) …
  const door = new THREE.Group();
  door.add(picture, slab);
  door.rotation.set(placement.lean, 0, placement.roll, "YXZ");
  door.scale.setScalar(placement.scale);
  // … on a stepped stone platform it grows out of
  stepGeometry ??= new THREE.BoxGeometry(1, 1, 1);
  stoneMaterial ??= patchIslandMaterial(new THREE.MeshStandardMaterial({ color: "#100d18", roughness: 0.5, metalness: 0.25 }), { rock: true });
  lipMaterial ??= new THREE.MeshBasicMaterial({ color: new THREE.Color(DOOR_GLASS.platformLightColor).multiplyScalar(DOOR_GLASS.platformLight) });
  const lipMat = lipMaterial; // (held per door: a dev remount may clear the shared one)
  const platform = new THREE.Group();
  const step = (w, d) => {
    const m = new THREE.Mesh(stepGeometry, stoneMaterial);
    m.scale.set(w, 1, d);
    platform.add(m);
    return m;
  };
  const sw = W * placement.scale;
  const sd = DEPTH * placement.scale;
  const t1 = step(sw + 0.9, sd + 1.1);
  const t2 = step(sw + 2.1, sd + 2.4);
  const t3 = step(sw + 3.4, sd + 3.9);
  const lip = (w, d) => {
    const m = new THREE.Mesh(stepGeometry, lipMaterial);
    m.scale.set(w + 0.02, 0.022, d + 0.02);
    platform.add(m);
    return m;
  };
  const l1 = lip(sw + 0.9, sd + 1.1);
  const l2 = lip(sw + 2.1, sd + 2.4);
  const T = 0.32; // step height

  const root = new THREE.Group();
  root.add(platform, door);
  root.rotation.y = placement.yaw;
  // (the water reflects the image and the platform; the glass stays out of
  // the mirrored pass, so its transmission is rendered once per frame)
  for (const o of [root, door, picture, platform, ...platform.children]) o.layers.enable(ISLAND.layer);

  let inward = -1;
  let height = 1; // platform: from its base (in the ground) to its top
  const place = (k) => {
    if (Math.abs(k - inward) < 1e-3) return;
    inward = k;
    const a = doorAnchor(placement, k);
    island.toWorld(a.x, a.y, a.u, root.position);
    height = a.y - a.base;
    t1.position.y = -T / 2;
    t1.scale.y = T;
    t2.position.y = -T * 1.5;
    t2.scale.y = T;
    const h3 = Math.max(height - T * 2, 0.3);
    t3.position.y = -T * 2 - h3 / 2;
    t3.scale.y = h3;
    l1.position.y = -T + 0.012;
    l2.position.y = -T * 2 + 0.012;
  };
  place(0);

  const centre = new THREE.Vector3();
  const [growFrom, growTo] = ISLAND.doors.grow;
  const easeOut = (x) => 1 - Math.pow(1 - x, 3);
  return {
    placement,
    group: root,
    slab,
    focus: 0,
    hover: 0,
    grown: 0,
    /** inward: 0..1 (narrow screens pull it towards the stream). */
    update(camera, time, dt, hovered, inwardTarget) {
      place(inwardTarget);
      // grows as the camera comes near (scroll-driven: it sinks back if you scroll back)
      const g = THREE.MathUtils.smoothstep(heroState.island.u, placement.u - growFrom, placement.u - growTo);
      const gp = easeOut(THREE.MathUtils.clamp(g / 0.5, 0, 1));
      const gd = easeOut(THREE.MathUtils.clamp((g - 0.35) / 0.65, 0, 1));
      this.grown = gd;
      platform.position.y = (gp - 1) * (height + 0.4);
      platform.visible = gp > 0.001;
      door.position.y = (gd - 1) * (H * placement.scale + 0.15);
      door.visible = gd > 0.001;
      root.updateMatrixWorld(true);
      clip.constant = -(root.position.y + platform.position.y) + 0.002;
      slab.getWorldPosition(centre);
      this.focus = (1 - THREE.MathUtils.smoothstep(camera.position.distanceTo(centre), 8, 40)) * gd;
      this.hover += ((hovered ? 1 : 0) - this.hover) * (1 - Math.exp(-6 * dt));
      syncGlass(glass, image, !!preview, maps);
      lipMat.color.set(DOOR_GLASS.platformLightColor).multiplyScalar(DOOR_GLASS.platformLight);
    },
    dispose() {
      glass.dispose();
      image.dispose();
    },
  };
}

/** The studio HDRI prefiltered for the glass's reflections (used by the doors alone). */
export function createGlassEnvironment(gl, hdr) {
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(gl);
  const target = pmrem.fromEquirectangular(hdr);
  pmrem.dispose();
  return target;
}

export function disposeDoorGeometry() {
  slabGeometry?.dispose();
  imageGeometry?.dispose();
  stepGeometry?.dispose();
  stoneMaterial?.dispose();
  lipMaterial?.dispose();
  stepGeometry = stoneMaterial = lipMaterial = null;
  ice?.normal.dispose();
  ice?.roughness.dispose();
  slabGeometry = imageGeometry = ice = null;
}
