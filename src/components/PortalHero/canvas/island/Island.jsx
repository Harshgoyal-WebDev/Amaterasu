"use client";

import { useEffect, useMemo } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { useGLTF, useTexture } from "@react-three/drei";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import * as THREE from "three";
import { CRYSTAL, DOOR_GLASS, ISLAND, ISLAND_LOOK, TUNNEL } from "../../config";
import { PROJECTS } from "../../content";
import { pointer } from "../../hooks/usePointer";
import { doorFocus, heroState } from "../../state";
import { pointerRay } from "../pointerRay";
import { island } from "../journey/journeyPath";
import { createDoor, createGlassEnvironment, disposeDoorGeometry } from "./door";
import { createDressing } from "./dressing";
import { createIslandFx } from "./fx";
import { MAX_GLOWS, islandUniforms, patchIslandMaterial } from "./islandMaterials";
import { doorPlacements } from "./islandShape";
import { createParticleCrystal, createPondFx } from "./particleCrystal";
import { createIslandSky } from "./sky";
import { buildTerrain, buildUnderside } from "./terrain";
import { createStream } from "./water";

const PREVIEW_URLS = PROJECTS.map((p) => p.preview).filter(Boolean);
const raycaster = new THREE.Raycaster();
const focusCentre = new THREE.Vector3();
const focusQuat = new THREE.Quaternion();
const focusFront = new THREE.Vector3();
const focusRight = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const ndc = new THREE.Vector2();
const glowColor = new THREE.Color();

/** Builds the whole island once (deterministic), and its per-frame logic. */
const GLASS_HDRI = "/assets/env/wooden_studio_19_1k.hdr"; // Poly Haven, CC0

function createIsland({ previews, gltfs, quality, gl, hdr }) {
  const root = new THREE.Group();
  root.visible = false;
  const L = ISLAND.layer;
  const low = quality.density < 0.8;

  const terrainMaterial = patchIslandMaterial(new THREE.MeshStandardMaterial({ color: ISLAND_LOOK.terrain, roughness: 0.92, metalness: 0.04 }), { terrain: true });
  const terrain = new THREE.Mesh(buildTerrain(low ? ISLAND.grid.low : ISLAND.grid.high), terrainMaterial);
  const undersideMaterial = patchIslandMaterial(new THREE.MeshStandardMaterial({ color: "#09070e", roughness: 0.82, metalness: 0.05, flatShading: true, side: THREE.DoubleSide }), { rock: true });
  const underside = new THREE.Mesh(buildUnderside(), undersideMaterial);

  const sky = createIslandSky();
  const skyMesh = new THREE.Mesh(sky.geometry, sky.material);
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -0.9; // after the tunnel's nebula (it adds onto it as that fades)

  const textures = new Map(PREVIEW_URLS.map((url, i) => [url, previews[i]]));
  for (const t of previews) {
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    t.needsUpdate = true;
  }
  gl.localClippingEnabled = true; // (the doors rise out of their platforms, clipped at the top)
  const glassEnv = createGlassEnvironment(gl, hdr);
  const doors = doorPlacements.map((placement) => createDoor(placement, textures.get(placement.project.preview) ?? null, glassEnv.texture));
  const slabs = doors.map((d) => d.slab);
  const crystal = createParticleCrystal(gl, low ? ISLAND.crystal.particles.low : ISLAND.crystal.particles.high);
  const stream = createStream();
  const pond = createPondFx(low ? 800 : 1800);
  const dressing = createDressing(gltfs, quality.density);
  const fx = createIslandFx(quality.density);

  for (const o of [terrain, underside, skyMesh]) o.layers.enable(L);
  root.add(skyMesh, terrain, underside, ...doors.map((d) => d.group), crystal.group, pond.group, stream.mesh, dressing.group, fx.group);

  // glow sources: the crystal (its heart, and its light on the pond) — the doors are pure glass, no light
  const glows = crystal.glowPoints.map((point, i) => ({ point, radius: i ? 11 : 9, strength: i ? 1.2 : 0.9 })).slice(0, MAX_GLOWS);

  const state = { hover: -1, cursor: false };
  const setHover = (i) => {
    state.hover = i;
    heroState.island.hover = i;
    const want = i >= 0;
    if (want !== state.cursor) {
      state.cursor = want;
      document.body.style.cursor = want ? "pointer" : "";
    }
  };

  /** The door under a ray, if it is close enough to be meant. */
  const pick = (ray) => {
    raycaster.ray.copy(ray);
    const hit = raycaster.intersectObjects(slabs, false)[0];
    if (!hit) return -1;
    const i = hit.object.userData.door;
    return doors[i].focus > 0.12 && doors[i].grown > 0.9 ? i : -1;
  };

  return {
    root,
    frame({ gl, scene, camera, size }, rawDt) {
      const j = heroState.journey;
      root.visible = j.islandVisible;
      if (!root.visible) {
        if (state.hover !== -1) setHover(-1);
        return;
      }
      const dt = Math.min(rawDt, 0.1);
      const time = heroState.time;
      skyMesh.position.copy(camera.position);
      sky.sync(time, j.island * (1 - j.underwater));
      terrainMaterial.color.set(ISLAND_LOOK.terrain);
      islandUniforms.uWaterLevel.value = island.water;
      islandUniforms.uIslandTime.value = time;
      islandUniforms.uCaustics.value = ISLAND_LOOK.caustics;
      islandUniforms.uCausticColor.value.set(ISLAND_LOOK.causticColor);

      // hover: the cursor over a door (fine pointers; touch just taps) — not while one is open
      let hover = -1;
      if (pointer.active && heroState.island.u > -40 && doorFocus.index < 0) hover = pick(pointerRay(camera));
      if (hover !== state.hover) setHover(hover);

      // narrow screens: the doors step in towards the stream, into frame
      const aspect = size.width / size.height;
      const inward = ISLAND.doors.mobileInward * THREE.MathUtils.clamp((1.25 - aspect) / 0.75, 0, 1);
      doors.forEach((door, i) => door.update(camera, time, dt, hover === i, inward));
      // the close-up of the open door: in front of it, a little to one side (the panel takes the other)
      const open = doors[doorFocus.index >= 0 ? doorFocus.index : heroState.island.focus];
      if (open) {
        open.slab.getWorldPosition(focusCentre);
        open.group.getWorldQuaternion(focusQuat);
        focusFront.set(0, 0, 1).applyQuaternion(focusQuat).setY(0).normalize();
        focusRight.crossVectors(focusFront, UP).negate(); // the camera's right, looking at the door
        const narrow = aspect < 1;
        const s = open.placement.scale;
        heroState.island.focusTarget.copy(focusCentre).addScaledVector(focusRight, narrow ? 0 : 1.45 * s).addScaledVector(UP, narrow ? -1.7 * s : 0);
        heroState.island.focusPos.copy(focusCentre).addScaledVector(focusFront, (narrow ? 8.5 : 5.6) * s).addScaledVector(focusRight, narrow ? 0 : 0.5).addScaledVector(UP, 0.15);
      }
      // the cube is only seen (and simulated) under the water: the dive reveals it
      const under = j.underwater;
      crystal.group.visible = under > 0.01;
      if (crystal.group.visible) crystal.update({ camera, size, gl }, time, rawDt, under > 0.6, under);
      dressing.update(time);

      gl.transmissionResolutionScale = DOOR_GLASS.resolution;
      // violet light from the crystal on the ground and water
      glowColor.set(ISLAND_LOOK.portalColor);
      glows.forEach((g, i) => {
        const k = ISLAND_LOOK.doorLight * g.strength * CRYSTAL.light * (crystal.group.visible ? 1 : 0);
        islandUniforms.uGlowPos.value[i].copy(g.point);
        islandUniforms.uGlowColor.value[i].set(glowColor.r * k, glowColor.g * k, glowColor.b * k);
        islandUniforms.uGlowRadius.value[i] = g.radius;
      });

      const pixel = size.height * gl.getPixelRatio() * camera.projectionMatrix.elements[5] * 0.5;
      pond.update(time, pixel, j.underwater, ISLAND_LOOK.plankton, ISLAND_LOOK.shafts, ISLAND_LOOK.causticColor);
      fx.update(time, pixel, scene.fog?.density ?? 0, heroState.island.contact, 1 - 0.7 * j.islandReveal);
      stream.update({ gl, scene, camera, size }, time, quality.reflectionScale, j.island > 0.02);
    },
    /** A click / tap on the canvas: open the project whose door it lands on. */
    click(event, camera, canvas) {
      if (!root.visible) return;
      // a door open in close-up: a click on the scene goes back to the island
      if (doorFocus.index >= 0) {
        doorFocus.close();
        return;
      }
      const rect = canvas.getBoundingClientRect();
      ndc.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -(((event.clientY - rect.top) / rect.height) * 2 - 1));
      raycaster.setFromCamera(ndc, camera);
      const i = pick(raycaster.ray);
      if (i >= 0) doorFocus.open(i); // the close-up (its panel has the link)
    },
    dispose() {
      if (state.cursor) document.body.style.cursor = "";
      terrain.geometry.dispose();
      terrainMaterial.dispose();
      underside.geometry.dispose();
      undersideMaterial.dispose();
      sky.dispose();
      doors.forEach((d) => d.dispose());
      disposeDoorGeometry();
      glassEnv.dispose();
      crystal.dispose();
      pond.dispose();
      stream.dispose();
      dressing.dispose();
      fx.dispose();
    },
  };
}

/**
 * Chapter 02 — the Temporal Island (see ISLAND in config.js): the floating
 * island the fall comes out over, its stream, the frosted project doors on
 * its banks and the contact portal at the end. Drawn only once the camera
 * nears the tunnel's exit; nothing mounts or rebuilds while scrolling.
 */
export default function Island({ quality }) {
  const previews = useTexture(PREVIEW_URLS);
  const gltfs = useGLTF(
    TUNNEL.rocks.map((r) => r.url),
    false,
    true,
  );
  const hdr = useLoader(HDRLoader, GLASS_HDRI);
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const world = useMemo(
    () => createIsland({ previews: Array.isArray(previews) ? previews : [previews], gltfs, quality, gl, hdr }),
    [previews, gltfs, quality, gl, hdr],
  );
  useEffect(() => () => world.dispose(), [world]);

  // every light also lights the stream's mirrored view (same light set in
  // both passes → no shader variants between them)
  useEffect(() => {
    scene.traverse((o) => {
      if (o.isLight) o.layers.enable(ISLAND.layer);
    });
  }, [scene]);

  useEffect(() => {
    const canvas = gl.domElement;
    const onClick = (e) => world.click(e, camera, canvas);
    canvas.addEventListener("click", onClick);
    return () => canvas.removeEventListener("click", onClick);
  }, [gl, camera, world]);

  useFrame((state, dt) => world.frame(state, dt));

  return <primitive object={world.root} />;
}
