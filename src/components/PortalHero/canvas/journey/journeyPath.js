import * as THREE from "three";
import { BOULDER, ISLAND, JOURNEY, PORTAL, VOID } from "../../config";
import { heroState } from "../../state";
import { crystalAnchor, doorAnchor, doorPlacements, streamX } from "../island/islandShape";

/**
 * The whole journey as one camera path (see JOURNEY in config.js).
 *
 *   - `curve`: Catmull-Rom (centripetal: no overshoot) through the hero knots
 *     and a generated tube past the portal: level out of the portal, a smooth
 *     tip-over (pitch eases in and out) into a straight dive with a slight
 *     sway, a smooth level-out facing the boulder, then on down past it.
 *   - `pace(p)`: scroll progress 0..1 → distance along the path 0..1, a
 *     monotone cubic through the JOURNEY.keys markers. Velocity is continuous
 *     everywhere; it is zero at both ends and at rest markers (the boulder).
 *   - Look: the portal centre during the hero, then down the tube, then the
 *     boulder, then down the tube again — blended by distance.
 *   - Roll: the camera leans gently into each sway of the dive (VOID.bank).
 *   - `boulderPose`: where the tube puts the boulder (facing the camera).
 *   - Chapter 02: past the rock tunnel the tube levels out into a long glide
 *     over the Temporal Island, settles low over its stream, follows it past
 *     the project doors and comes to rest before the contact portal.
 *     `island` maps island coordinates (see islandShape.js) to world space.
 *
 * Everything here is allocated once; `sampleJourney` writes into targets.
 */

const T = JOURNEY.tube;
const DEG = Math.PI / 180;
const smooth = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/* ---------------- the tube: straight, tip over, dive, level out ---------------- */
// distances (m) along the tube where each phase starts
const D = {};
D.tip1 = T.lead;
D.dive1 = D.tip1 + T.tipOver;
D.level1 = D.dive1 + T.fall;
D.glide = D.level1 + T.tipOver;
D.stop = D.glide + T.glide;
D.boulder = D.stop + T.boulderDistance;
D.tip2 = D.boulder + T.past;
D.dive2 = D.tip2 + T.tipOver;
D.tubeEnd = D.dive2 + T.after;
// chapter 02: out of the tunnel, over the island, down to the stream
const A = ISLAND.approach;
D.exit = D.tubeEnd + A.exitTip;
D.flare = D.exit + A.cruise;
D.streamStart = D.flare + A.flare;
D.corridorEnd = D.streamStart + ISLAND.corridor;
D.contact = D.streamStart + ISLAND.streamLength;
D.end = D.contact;

/** Dive weight 0 (level) … 1 (full dive) at distance d: eased in and out. */
const AFTER = T.diveAfter / T.dive; // (after the boulder: straight on, or a dive)
const diving = (d) => smooth(D.tip1, D.dive1, d) * (1 - smooth(D.level1, D.glide, d)) + smooth(D.tip2, D.dive2, d) * AFTER;
/** Pitch (rad, down) at d: the tunnel's dives, then out into the glide and level over the stream. */
const pitchAt = (d) => {
  const dive = T.dive * DEG;
  if (d <= D.tubeEnd) return dive * diving(d);
  const from = T.diveAfter * DEG;
  const glide = from + (A.cruiseAngle * DEG - from) * smooth(D.tubeEnd, D.exit, d);
  return glide * (1 - smooth(D.flare, D.streamStart, d));
};
/** Sway weight: only on the straight dives (inside the tunnel). */
const swaying = (d) =>
  (smooth(D.dive1 - 6, D.dive1 + 10, d) * (1 - smooth(D.level1 - 14, D.level1, d)) + smooth(D.dive2 - 6, D.dive2 + 10, d) * AFTER) *
  (1 - smooth(D.tubeEnd - 12, D.tubeEnd, d));
// (live: VOID.sway / VOID.swayLength, applied as the camera samples the path —
// the path and the tunnel round it are built straight down its axis)
const swayPhase = (d) => (2 * Math.PI * (d - D.dive1)) / Math.max(VOID.swayLength, 1);
const swayAt = (d) => (d > 0 ? VOID.sway * swaying(d) * Math.sin(swayPhase(d)) : 0);

const STEP = 0.05; // m, integration step
const spine = [];
{
  let y = 0;
  let z = 0;
  for (let d = 0; d <= D.end + STEP; d += STEP) {
    spine.push([y, z]);
    const pitch = pitchAt(d);
    y -= Math.sin(pitch) * STEP;
    z -= Math.cos(pitch) * STEP;
  }
}
const [sx, sy, sz] = T.start;
const spineAt = (d) => spine[Math.min(spine.length - 1, Math.max(0, Math.round(d / STEP)))];

/* ---------------- the island, placed where the path settles over its stream ---------------- */
const [ssY, ssZ] = spineAt(D.streamStart);
export const island = {
  z0: sz + ssZ, // world z of u 0
  water: sy + ssY - ISLAND.eye, // world y of the water
  /** Island coords → world. */
  toWorld: (x, y, u, out = new THREE.Vector3()) => out.set(x, island.water + y, island.z0 - u),
  /** World z → u. */
  uAt: (z) => island.z0 - z,
};
/** Metres downstream (u) of tube distance d. */
const uOf = (d) => ssZ - spineAt(d)[1];

/** Point on the tube at distance d (following the stream once over the island). */
function tubePoint(d, out = new THREE.Vector3()) {
  const [y, z] = spineAt(d);
  let x = sx;
  let dy = 0;
  if (d > D.tubeEnd) {
    const u = uOf(d);
    // out of the tunnel the camera lines up with the stream (its gap in the rim is the way in), then follows its meander
    x += streamX(u) * smooth(D.tubeEnd, D.exit + 10, d);
    dy = ISLAND.bob * Math.sin(u * 0.045 + 0.5) * smooth(D.streamStart - 10, D.streamStart + 25, d) * (1 - smooth(D.corridorEnd, D.corridorEnd + 20, d));
    // past the last doors it skims lower over the water, and once over the
    // pond's deep water it slips under, slowly, down to the cube
    dy -= (ISLAND.eye - ISLAND.skim) * smooth(D.streamStart + ISLAND.skimFrom, D.corridorEnd, d);
    dy -= (ISLAND.skim + ISLAND.sink) * smooth(D.corridorEnd - 6, D.contact - 1, d);
  }
  return out.set(x, sy + y + dy, sz + z);
}

// knots: hero → tube (dense; an exact knot at the stop, so it is precise)
const knots = JOURNEY.path.map((p) => new THREE.Vector3(...p));
const markerKnot = { start: 0, heroEnd: 1, portalFront: 3, portal: 4 };
markerKnot.voidStart = knots.length;
const KNOT_STEP = 2; // m
const toStop = Math.round(D.stop / KNOT_STEP);
for (let i = 0; i <= toStop; i++) knots.push(tubePoint((D.stop * i) / toStop));
markerKnot.stop = knots.length - 1;
// …then on through each stage of the journey, with an exact knot at each border
for (const [from, to, name] of [
  [D.stop, D.tubeEnd, "tubeEnd"],
  [D.tubeEnd, D.exit, "exit"],
  [D.exit, D.flare, "flare"],
  [D.flare, D.streamStart, "streamStart"],
  [D.streamStart, D.corridorEnd, "corridorEnd"],
  [D.corridorEnd, D.contact, "contact"],
]) {
  const steps = Math.max(1, Math.round((to - from) / KNOT_STEP));
  for (let i = 1; i <= steps; i++) knots.push(tubePoint(from + ((to - from) * i) / steps));
  markerKnot[name] = knots.length - 1;
}
markerKnot.end = knots.length - 1;

export const curve = new THREE.CatmullRomCurve3(knots, false, "centripetal");
// fine arc-length table: the default (200) makes the speed step visibly on a long path
curve.arcLengthDivisions = 16000;
curve.updateArcLengths();
const LENGTH_SAMPLES = 16000;
const lengths = curve.getLengths(LENGTH_SAMPLES);
export const pathLength = lengths[LENGTH_SAMPLES];

/** Distance fraction (0..1) of a knot. */
function knotS(index) {
  const t = index / (knots.length - 1);
  return lengths[Math.round(t * LENGTH_SAMPLES)] / pathLength;
}
const metres = (m) => m / pathLength;

/** Named distance fractions along the path. */
export const marks = {
  start: 0,
  heroEnd: knotS(markerKnot.heroEnd),
  portalFront: knotS(markerKnot.portalFront),
  portal: knotS(markerKnot.portal),
  voidStart: knotS(markerKnot.voidStart),
  stop: knotS(markerKnot.stop),
  tubeEnd: knotS(markerKnot.tubeEnd),
  exit: knotS(markerKnot.exit),
  flare: knotS(markerKnot.flare),
  streamStart: knotS(markerKnot.streamStart),
  corridorEnd: knotS(markerKnot.corridorEnd),
  contact: 1,
  end: 1,
};
marks.emerge = marks.stop - metres(20);
const tubeStartS = marks.voidStart;
/** Tube distance (m) of a path fraction s (past the portal). */
const tubeDistance = (s) => (s - tubeStartS) * pathLength;

/* ---------------- the boulder, placed by the tube ---------------- */
// level there, heading -z: its front (+Z) faces straight back at the camera
const boulderCentre = tubePoint(D.boulder);
const quaternion = new THREE.Quaternion();
const focusLocal = new THREE.Vector3(...BOULDER.focus);
const position = boulderCentre.clone().sub(focusLocal);
export const boulderPose = {
  position,
  quaternion,
  rotationY: 0,
  matrix: new THREE.Matrix4().compose(position, quaternion, new THREE.Vector3(1, 1, 1)),
  /** World point of a boulder-local point. */
  toWorld: (local, out = new THREE.Vector3()) => out.copy(local).applyQuaternion(quaternion).add(position),
};
boulderPose.inverse = boulderPose.matrix.clone().invert();
export const boulderFocus = boulderPose.toWorld(focusLocal);

/* ---------------- pace: monotone cubic (Fritsch–Carlson) ---------------- */
const xs = JOURNEY.keys.map(([screens]) => screens / JOURNEY.scrollLength);
const ys = JOURNEY.keys.map(([, m]) => marks[m]);
const rests = JOURNEY.keys.map(([, , rest]) => !!rest);
const makeSlopes = (rests) => {
  const n = xs.length;
  const d = [];
  for (let k = 0; k < n - 1; k++) d.push((ys[k + 1] - ys[k]) / (xs[k + 1] - xs[k]));
  const m = new Array(n).fill(0); // ends stay 0: ease in / ease out
  for (let k = 1; k < n - 1; k++) m[k] = rests[k] || d[k - 1] * d[k] <= 0 ? 0 : (d[k - 1] + d[k]) / 2;
  for (let k = 0; k < n - 1; k++) {
    if (d[k] === 0) {
      m[k] = m[k + 1] = 0;
      continue;
    }
    const a = m[k] / d[k];
    const b = m[k + 1] / d[k];
    const h = a * a + b * b;
    if (h > 9) {
      const tau = 3 / Math.sqrt(h);
      m[k] = tau * a * d[k];
      m[k + 1] = tau * b * d[k];
    }
  }
  return m;
};
// (with the rests — the camera eases to a stop at the boulder — and, once it
// has burst, without: the scroll carries on through, either way, smoothly)
const slopesRest = makeSlopes(rests);
const slopesFree = makeSlopes(rests.map(() => false));

export function pace(p) {
  const slopes = heroState.journey.broken ? slopesFree : slopesRest;
  if (p <= xs[0]) return ys[0];
  const last = xs.length - 1;
  if (p >= xs[last]) return ys[last];
  let k = 0;
  while (p > xs[k + 1]) k++;
  const h = xs[k + 1] - xs[k];
  const t = (p - xs[k]) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * ys[k] + (t3 - 2 * t2 + t) * h * slopes[k] + (-2 * t3 + 3 * t2) * ys[k + 1] + (t3 - t2) * h * slopes[k + 1]
  );
}

/** Scroll progress of a marker. */
export const progressOf = (marker) => JOURNEY.keys.find(([, m]) => m === marker)[0] / JOURNEY.scrollLength;
/** Scroll progress of a number of screens of scrolling. */
export const screens = (n) => n / JOURNEY.scrollLength;

/* ---------------- look + roll ---------------- */
const portalFocus = new THREE.Vector3(...JOURNEY.portalFocus);
const endPoint = curve.getPointAt(1);
const endTangent = curve.getTangentAt(1);
const ahead = new THREE.Vector3();
const glanceAt = new THREE.Vector3();

/* island look targets: the far end (the reveal), each door, the particle crystal */
export const crystalFocusWorld = island.toWorld(crystalAnchor.x, crystalAnchor.y - 2.2, crystalAnchor.u); // (a little low: the cube sits above the words)
const vistaPoint = island.toWorld(crystalAnchor.x, 4, crystalAnchor.u + 40);
const doorFocus = doorPlacements.map((door) => {
  const a = doorAnchor(door);
  return { u: door.u, point: island.toWorld(a.x, a.y + ISLAND.doors.size[1] * 0.5 * door.scale, a.u) };
});

/** Camera position + look-at at scroll progress p. Returns { s, bank } (bank -1..1). */
const out = { s: 0, bank: 0 };
export function sampleJourney(p, position, target) {
  const s = pace(p);
  curve.getPointAt(s, position);
  const dCam = tubeDistance(s);
  // down the tube; past the end, continue along the final tangent (and
  // further ahead over the island: a calmer gaze)
  const look = JOURNEY.lookAhead + (ISLAND.lookAhead - JOURNEY.lookAhead) * smooth(D.tubeEnd, D.exit + 20, dCam);
  const sa = s + metres(look);
  if (sa <= 1) curve.getPointAt(sa, ahead);
  else ahead.copy(endPoint).addScaledVector(endTangent, (sa - 1) * pathLength);
  // the dive's sway (live): the camera drifts, its aim along the tunnel's
  // axis (VOID.swayLook 0) or along its own path (1)
  position.x += swayAt(dCam);
  ahead.x += swayAt(tubeDistance(Math.min(sa, 1))) * VOID.swayLook;
  const wPortal = 1 - smooth(marks.heroEnd, marks.portal, s);
  // (fades out before the camera reaches where the boulder stood, 6.65 m on)
  const wBoulder = smooth(marks.stop - metres(24), marks.stop - metres(2), s) * (1 - smooth(marks.stop + metres(0.3), marks.stop + metres(4), s));
  target.copy(ahead).lerp(portalFocus, wPortal).lerp(boulderFocus, wBoulder);
  if (dCam > D.tubeEnd) {
    // the reveal glide looks out towards the far end of the island
    const wVista = ISLAND.vista * smooth(D.tubeEnd + 5, D.exit + 25, dCam) * (1 - smooth(D.flare - 10, D.streamStart, dCam));
    target.lerp(vistaPoint, wVista);
    // a glance at each door as it comes up (more on narrow screens, where they sit at the edges)
    const u = uOf(dCam);
    const glance = ISLAND.glance * (heroState.camera.aspect < 1 ? 1.8 : 1);
    for (const door of doorFocus) {
      const w = glance * Math.exp(-(((u - (door.u - 11)) / 9) ** 2));
      if (w > 0.002) target.lerp(glanceAt.copy(door.point), w);
    }
    // and settles on the particle crystal at the end
    target.lerp(crystalFocusWorld, smooth(D.contact - 45, D.contact - 3, dCam));
  }
  // lean into each sway of the dive (signed: -1 … 1)
  out.s = s;
  const d = tubeDistance(s);
  out.bank = d > 0 && VOID.sway > 0 ? -swaying(d) * Math.sin(swayPhase(d)) : 0;
  return out;
}

/** Camera's island coordinate u (metres downstream) at path fraction s — negative before the stream. */
export const streamUAt = (s) => uOf(tubeDistance(s));
/** Tube distances (m) of the stages (see D). */
export const tubeStages = D;

/** Scroll progress at which the camera's z first passes `z` (hero → portal part only). */
export function progressAtZ(z) {
  const v = new THREE.Vector3();
  let lo = 0;
  let hi = progressOf("voidStart") + 0.02;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    curve.getPointAt(pace(mid), v);
    if (v.z > z) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Progress where the camera is inside the portal rim (crossing peak). */
export const crossingProgress = progressAtZ((PORTAL.faces.rim + PORTAL.faces.rim - PORTAL.rimDepth) / 2);

