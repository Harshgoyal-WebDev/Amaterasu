import * as THREE from "three";
import { ISLAND, ISLAND_LOOK, TUNNEL } from "../../config";
import { curve, island, marks } from "../journey/journeyPath";
import { patchIslandMaterial } from "./islandMaterials";
import { doorAnchor, doorPlacements, fbm, mulberry, outsideRim, pool, shoreDistance, terrainHeight } from "./islandShape";

/**
 * The island's rock: faceted obsidian spires (a few variants, instanced),
 * distant mountains round the rim, the tunnel's rock models reused as shore
 * boulders and as asteroids drifting in the open space before the island,
 * and small violet crystals glinting along the banks. A handful of draw calls.
 */
const SPIRE_VARIANTS = 4;

/** A jagged, leaning spire 1 m tall, base radius 1 (flat-shaded facets). */
function spireGeometry(seed) {
  const rnd = mulberry(seed);
  const radial = 10 + Math.floor(rnd() * 4);
  const rings = 18;
  const lean = (rnd() - 0.5) * 0.35;
  const twist = (rnd() - 0.5) * 1.2;
  const positions = [];
  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const radius = Math.pow(1 - t, 1.25) * (0.85 + 0.3 * rnd()) + (r === rings ? 0 : 0.02);
    for (let a = 0; a < radial; a++) {
      const ang = (a / radial) * Math.PI * 2 + t * twist + (rnd() - 0.5) * 0.12;
      // broken, fluted rock: long vertical ridges, the odd chip — no stacked ledges
      const jag = 1 + 0.3 * fbm(a * 0.62 + seed, r * 0.12, 3) + (a % 3 === 0 ? 0.1 : 0) + (rnd() - 0.5) * 0.08;
      positions.push(Math.cos(ang) * radius * jag + lean * t * t, t + (rnd() - 0.5) * 0.02, Math.sin(ang) * radius * jag);
    }
  }
  const index = [];
  for (let r = 0; r < rings; r++) {
    for (let a = 0; a < radial; a++) {
      const i0 = r * radial + a;
      const i1 = r * radial + ((a + 1) % radial);
      index.push(i0, i0 + radial, i1, i1, i0 + radial, i1 + radial);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(index);
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  g.dispose();
  return flat;
}

const doorKeepOut = doorPlacements.map((d) => doorAnchor(d));
const nearDoor = (x, u, r) => doorKeepOut.some((a) => Math.hypot(a.x - x, a.u - u) < r);
const nearPortalView = (x, u) => Math.hypot((x - pool.x) / (pool.radius + 22), (u - pool.u) / (pool.along + 22)) < 1 || (u > 100 && u < pool.u && Math.abs(x - pool.x) < 30);

const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler();
const pos = new THREE.Vector3();
const scl = new THREE.Vector3();

function instanced(geometry, material, items, compose) {
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(items.length, 1));
  mesh.count = items.length;
  items.forEach((it, i) => mesh.setMatrixAt(i, compose(it)));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.layers.enable(ISLAND.layer);
  return mesh;
}

export function createDressing(rockGltfs, density = 1) {
  const rnd = mulberry(ISLAND.seed + 99);
  const group = new THREE.Group();
  const disposables = [];
  const stone = patchIslandMaterial(new THREE.MeshStandardMaterial({ color: "#0d0a14", roughness: 0.7, metalness: 0.1, flatShading: true }), { rock: true });
  disposables.push(stone);

  /* ---- spires: small near the banks, taller and denser further out ---- */
  const spireGeos = Array.from({ length: SPIRE_VARIANTS }, (_, k) => spireGeometry(400 + k * 31));
  disposables.push(...spireGeos);
  const spires = Array.from({ length: SPIRE_VARIANTS }, () => []);
  const [hMin, hMax] = ISLAND.spires.height;
  let tries = 0;
  const target = Math.round(ISLAND.spires.count * Math.max(0.6, density));
  let placed = 0;
  while (placed < target && tries++ < target * 40) {
    const x = ISLAND.bounds.x[0] + rnd() * (ISLAND.bounds.x[1] - ISLAND.bounds.x[0]);
    const u = ISLAND.edge.u[0] + 10 + rnd() * (ISLAND.edge.u[1] - ISLAND.edge.u[0] - 20);
    if (outsideRim(x, u) > -5) continue;
    const d = shoreDistance(x, u);
    if (d < 5.5 || nearDoor(x, u, 10) || nearPortalView(x, u)) continue;
    // near the stream only the odd small one; further out, the forest of spires —
    // sparse and low on the near third (the reveal looks out over it)
    const nearRim = THREE.MathUtils.smoothstep(u, ISLAND.edge.u[0] + 20, -20);
    if (rnd() > (0.12 + 0.88 * THREE.MathUtils.smoothstep(d, ISLAND.spires.clear, ISLAND.spires.clear + 45)) * (0.2 + 0.8 * nearRim)) continue;
    const far = THREE.MathUtils.smoothstep(d, 8, 75);
    const h = (hMin + Math.pow(rnd(), 1.6) * (hMax - hMin)) * (0.35 + 0.8 * far) * (0.35 + 0.65 * nearRim);
    const r = h * (0.1 + rnd() * 0.08);
    spires[placed % SPIRE_VARIANTS].push({ x, u, y: terrainHeight(x, u) - 1.2, h, r, rot: rnd() * Math.PI * 2, tilt: (rnd() - 0.5) * 0.12 });
    placed++;
  }
  /* ---- mountains: big jagged masses round the rim and beyond the portal ---- */
  const [mMin, mMax] = ISLAND.mountains.height;
  for (let i = 0; i < ISLAND.mountains.count; i++) {
    const a = (i / ISLAND.mountains.count) * Math.PI * 2 + rnd() * 0.2;
    // more of them at the far end (they frame the portal); none at the near end (the reveal looks over it)
    const farEnd = Math.sin(a) > 0.3;
    if (Math.sin(a) < -0.25) continue;
    let r = 30;
    const cx = Math.cos(a);
    const cu = Math.sin(a);
    const uc = (ISLAND.edge.u[0] + ISLAND.edge.u[1]) / 2;
    while (r < 400 && outsideRim(cx * r, uc + cu * r) < -14 - rnd() * 10) r += 3;
    const x = cx * r;
    const u = uc + cu * r;
    const h = (mMin + rnd() * (mMax - mMin)) * (farEnd ? 1 : 0.7);
    spires[i % SPIRE_VARIANTS].push({ x, u, y: terrainHeight(x, u) - 6, h, r: h * (0.32 + rnd() * 0.12), rot: rnd() * 6.28, tilt: (rnd() - 0.5) * 0.08 });
  }
  spires.forEach((items, k) => {
    group.add(
      instanced(spireGeos[k], stone, items, (it) =>
        m4.compose(island.toWorld(it.x, it.y, it.u, pos), q.setFromEuler(e.set(it.tilt, it.rot, it.tilt * 0.7)), scl.set(it.r, it.h, it.r)),
      ),
    );
  });

  /* ---- shore boulders: the tunnel's rock models along the banks ---- */
  const rockMaterials = [];
  const rockMeshes = rockGltfs.map((gltf, k) => {
    let source = null;
    gltf.scene.traverse((o) => {
      if (o.isMesh && !source) source = o;
    });
    gltf.scene.updateMatrixWorld(true);
    const local = source.matrixWorld.clone();
    const material = patchIslandMaterial(source.material.clone());
    material.emissiveIntensity = TUNNEL.rocks[k].emissive * 0.45;
    rockMaterials.push({ material, base: TUNNEL.rocks[k].emissive * 0.45 });
    disposables.push(material);
    const items = [];
    const n = Math.round((ISLAND.rocks.count / rockGltfs.length) * Math.max(0.6, density));
    let guard = 0;
    while (items.length < n && guard++ < n * 60) {
      const u = ISLAND.edge.u[0] + 30 + rnd() * (pool.u + 30 - ISLAND.edge.u[0]);
      const x = (rnd() - 0.5) * 70;
      const d = shoreDistance(x, u);
      if (d < -0.4 || d > 14 || nearDoor(x, u, 5.5) || (u > 130 && Math.abs(x - pool.x) < 10 && d < 2)) continue;
      const [s0, s1] = ISLAND.rocks.scale;
      const s = (s0 + Math.pow(rnd(), 1.8) * (s1 - s0)) * (0.7 + 0.5 * THREE.MathUtils.smoothstep(d, 0, 12));
      items.push({ x, u, y: terrainHeight(x, u) - s * 0.25, s, rot: [rnd() * 6.28, rnd() * 6.28, rnd() * 6.28] });
    }
    return instanced(source.geometry, material, items, (it) =>
      m4.compose(island.toWorld(it.x, it.y, it.u, pos), q.setFromEuler(e.set(...it.rot)), scl.setScalar(it.s)).multiply(local),
    );
  });
  group.add(...rockMeshes);

  /* ---- asteroids: drifting in the open space between the tunnel and the island ---- */
  const asteroidSets = rockGltfs.map((gltf, k) => {
    let source = null;
    gltf.scene.traverse((o) => {
      if (o.isMesh && !source) source = o;
    });
    const items = [];
    const n = Math.ceil(ISLAND.asteroids.count / rockGltfs.length);
    const T = new THREE.Vector3();
    const N = new THREE.Vector3();
    const B = new THREE.Vector3();
    for (let i = 0, guard = 0; i < n && guard < n * 40; i++, guard++) {
      const s = marks.tubeEnd - 0.01 + rnd() * (marks.flare - marks.tubeEnd);
      curve.getTangentAt(s, T);
      N.crossVectors(T, new THREE.Vector3(0, 1, 0)).normalize();
      B.crossVectors(N, T).normalize();
      const a = rnd() * Math.PI * 2;
      const r = 16 + Math.pow(rnd(), 0.7) * 70;
      const p = curve.getPointAt(s).addScaledVector(N, Math.cos(a) * r).addScaledVector(B, Math.sin(a) * r * 0.8);
      // never over the island itself: only out in the open space round it
      if (outsideRim(p.x, island.uAt(p.z)) < 12) {
        i--;
        continue;
      }
      const [s0, s1] = ISLAND.asteroids.scale;
      items.push({
        p,
        s: s0 + Math.pow(rnd(), 2) * (s1 - s0),
        rest: new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd() * 6.28, rnd() * 6.28, rnd() * 6.28)),
        axis: new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(),
        spin: 0.03 + rnd() * 0.08,
        drift: N.clone().multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a)).multiplyScalar(0.25 + rnd() * 0.35),
      });
    }
    gltf.scene.updateMatrixWorld(true);
    const local = source.matrixWorld.clone();
    const mesh = new THREE.InstancedMesh(source.geometry, rockMaterials[k].material, items.length);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    group.add(mesh);
    return { mesh, items, local };
  });

  /* ---- crystals: small violet shards in clusters along the banks, at the doors' feet and round the pool ---- */
  const crystalGeo = new THREE.OctahedronGeometry(1, 0);
  // faceted, glassy shards: each facet glows a little differently, catching the key light
  const crystalMat = new THREE.MeshStandardMaterial({
    color: "#1a0b33",
    emissive: new THREE.Color(ISLAND_LOOK.crystalColor),
    emissiveIntensity: ISLAND_LOOK.crystal,
    roughness: 0.5, // (glossier facets mirror the key light into blinding glints)
    metalness: 0,
    flatShading: true,
  });
  crystalMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
  totalEmissiveRadiance *= 0.3 + 0.7 * pow(abs(dot(normal, normalize(vec3(0.35, 0.8, 0.45)))), 2.0);`,
    );
  };
  crystalMat.customProgramCacheKey = () => "island-crystal";
  disposables.push(crystalGeo, crystalMat);
  const shards = [];
  const cluster = (x, u, count, size) => {
    for (let i = 0; i < count; i++) {
      const cx = x + (rnd() - 0.5) * 1.2;
      const cu = u + (rnd() - 0.5) * 1.2;
      const h = (0.25 + rnd() * 0.55) * size;
      shards.push({ x: cx, u: cu, y: terrainHeight(cx, cu) + h * 0.3, h, w: h * (0.16 + rnd() * 0.1), tilt: [(rnd() - 0.5) * 0.9, rnd() * 6.28, (rnd() - 0.5) * 0.9] });
    }
  };
  let guard = 0;
  let clusters = 0;
  while (clusters < ISLAND.crystals.clusters && guard++ < 6000) {
    const u = ISLAND.edge.u[0] + 30 + rnd() * (pool.u + 20 - ISLAND.edge.u[0]);
    const x = (rnd() - 0.5) * 60;
    const d = shoreDistance(x, u);
    if (d < 0.2 || d > 7 || nearDoor(x, u, 2.5)) continue;
    cluster(x, u, 2 + Math.floor(rnd() * 4), 0.7 + rnd() * 0.8);
    clusters++;
  }
  for (const a of doorKeepOut) {
    cluster(a.x + 2.4, a.u + 0.6, 4, 1.1);
    cluster(a.x - 2.2, a.u - 0.8, 3, 0.9);
  }
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const x = pool.x + Math.cos(a) * (pool.radius + 1.5);
    const u = pool.u + Math.sin(a) * (pool.along + 1.5);
    if (Math.sin(a) > -0.4) cluster(x, u, 3, 1.2);
  }
  const crystals = instanced(crystalGeo, crystalMat, shards, (it) =>
    m4.compose(island.toWorld(it.x, it.y, it.u, pos), q.setFromEuler(e.set(...it.tilt)), scl.set(it.w, it.h, it.w)),
  );
  group.add(crystals);

  const crystalColor = new THREE.Color();
  return {
    group,
    asteroidSets,
    update(time) {
      crystalMat.emissive.copy(crystalColor.set(ISLAND_LOOK.crystalColor));
      crystalMat.emissiveIntensity = ISLAND_LOOK.crystal;
      for (const { mesh, items, local } of asteroidSets) {
        items.forEach((it, i) => {
          pos.copy(it.p).addScaledVector(it.drift, Math.sin(time * 0.035 + i * 1.7) * 14); // a slow drift, out and back
          q.setFromAxisAngle(it.axis, time * it.spin).multiply(it.rest);
          mesh.setMatrixAt(i, m4.compose(pos, q, scl.setScalar(it.s)).multiply(local));
        });
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      disposables.forEach((d) => d.dispose());
      group.traverse((o) => o.isInstancedMesh && o.dispose());
    },
  };
}
