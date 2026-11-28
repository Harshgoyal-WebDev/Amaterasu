import * as THREE from "three";
import { CAMERA, JOURNEY } from "./config";

/**
 * Mutable journey state, read every frame by the canvas (no React re-renders).
 *
 * Written by the scroll timeline (hooks/usePortalJourney.js) — the only
 * thing that moves the camera — and read by the scene:
 *   camera   pose along the journey path (+ cursor parallax amount)
 *   fx       effect multipliers (1 = at rest)
 *   journey  where we are: progress, which worlds are visible, stage weights
 */
export const heroState = {
  camera: {
    position: new THREE.Vector3(...CAMERA.position),
    target: new THREE.Vector3(...JOURNEY.portalFocus),
    /** 0 = cursor parallax off, 1 = full. */
    parallax: 1,
    /** -1..1 lean into the dive's sway (× VOID.bank °). */
    bank: 0,
    /** Viewport aspect (written by CameraRig; narrow screens reframe the island). */
    aspect: 1.6,
    /** × field of view (wider over the island). */
    fovScale: 1,
  },
  fx: {
    particleIntensity: 1, // node + thread brightness
    displacement: 1, // idle + cursor motion of the network
    cursorStrength: 1, // how hard the cursor pushes the network
    glowIntensity: 1, // portal edge glow, violet lights and bloom
    waterIntensity: 1, // reflections on the water
    rippleIntensity: 1, // cursor + drip ripples
    awaken: 0, // 0..1: web nodes near the gate brighten, more filaments pulse
    mist: 1, // ground mist intensity
    ambient: 1, // hero moon / fill / rake lights
  },
  journey: {
    progress: 0, // 0..1 scroll progress (smoothed by the scrub)
    hero: true, // corridor, water, web, mist drawn (and simulated)
    tunnel: true, // rocks drawn (glimpsed through the portal, then all around)
    reveal: 0, // 0..1 the void goes from a dim glimpse to full strength (crossing)
    boulder: false, // the Skills Boulder drawn
    void: 0, // 0..1 the camera is in the void past the portal (lights / fog)
    arrival: 0, // 0..1 settling in front of the boulder
    arrived: false, // stopped in front of the boulder
    broken: false, // the boulder has burst: the scroll carries on past it
    uncovered: 0, // 0..1 share of the skills' gravel cleared (cracks light up with it)
    warp: 0, // 0..1 portal-crossing distortion
    motionFx: 1, // 0 for reduced motion: no warp / speed blur
    speed: 0, // 0..1 camera speed (eased), drives the fall's motion effects
    velocity: new THREE.Vector3(), // m/s, eased: motion-blurs the void's dust
    island: 0, // 0..1 out of the tunnel into the island's world (sky, fog, light)
    islandVisible: false, // the island drawn (and its reflection rendered)
    islandReveal: 0, // 0..1 the island emerging from the haze
    underwater: 0, // 0..1 the camera is under the pond's surface (the end)
  },
  /** Chapter 02 — the Temporal Island. */
  island: {
    u: -1e4, // camera's metres downstream along the stream (negative before it)
    contact: 0, // 0..1 arriving at the contact portal (its words appear)
    hover: -1, // door under the cursor
    focus: -1, // the door opened in close-up (-1: none)
    focusAmount: 0, // 0..1 the camera turned to it (animated)
    focusPos: new THREE.Vector3(), // the close-up's camera position / look-at (world)
    focusTarget: new THREE.Vector3(),
  },
  /** Effect clock (seconds). Advanced by FxClock; slowed for reduced motion. */
  time: 0,
};

/** The door close-up (clicking a project door): the canvas opens it, the HTML panel shows it. */
export const doorFocus = {
  index: -1,
  listeners: new Set(),
  open(i) {
    if (this.index === i) return;
    this.index = i;
    this.listeners.forEach((l) => l(i));
  },
  close() {
    if (this.index === -1) return;
    this.index = -1;
    this.listeners.forEach((l) => l(-1));
  },
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  },
};
