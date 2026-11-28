"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import { quadVertex, compositeFragment } from "./shaders";
import { FluidSim } from "./fluidSim";
import { createHeading, drawHeading, headingFontFamily, introDone } from "./headingTexture";

const DEFAULT_HEADINGS = { base: ["Tony", "Stark"], reveal: ["Victor", "Von Doom"] };

// Fully transparent stand-in until the heading canvases exist (a null sampler can read as black).
const EMPTY = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
EMPTY.needsUpdate = true;

function prepareTexture(tex) {
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
}

const PARALLAX = 0.0104; // keep in sync with PARALLAX in shaders.js

const coverScale = (rs, ri) => (rs < ri ? [rs / ri, 1] : [1, ri / rs]);

/**
 * Pick where on screen both split lines sit (splitX) and the one zoom both images
 * share, so each still covers the frame (with parallax room) at the smallest zoom.
 * Centring both seams at 0.5 would force ~9% zoom on these images and crop Doom's
 * face; letting the seam sit at ~0.47 needs only ~2%.
 */
function imageLayout(frameAspect, images) {
  const m = PARALLAX * 1.2;
  const zoomFor = (splitX) =>
    images.reduce((z, { aspect, focus }) => {
      const [sx, sy] = coverScale(frameAspect, aspect);
      return Math.max(
        z,
        (splitX * sx) / (focus - m),
        ((1 - splitX) * sx) / (1 - focus - m),
        sy / (1 - 2 * m)
      );
    }, 1);
  let best = { zoom: Infinity, splitX: 0.5 };
  for (let x = 0.3; x <= 0.7001; x += 0.001) {
    const zoom = zoomFor(x);
    if (zoom < best.zoom - 1e-6 || (Math.abs(zoom - best.zoom) < 1e-6 && Math.abs(x - 0.5) < Math.abs(best.splitX - 0.5))) {
      best = { zoom, splitX: x };
    }
  }
  return best;
}

// GSAP "power3.in": a slow, gathering start that accelerates hard out to the corners.
const spillEase = (t) => t * t * t;

/**
 * pointer.current = { x, y (0..1 uv, y up), moved: bool, clickId, clickX, clickY }
 * fluid: optional overrides for FLUID_DEFAULTS (cursorSize, dissipation, ...).
 * onSpillStart(target): called when a spill begins; target is "reveal" (spilling to the
 *   Doom image) or "base" (spilling back to Iron Man).
 * spillDuration: seconds for a click spill to run (it covers the screen well before the end).
 * headings: { base: [lines], reveal: [lines] } drawn on each image's layer.
 * baseDepthSrc / revealDepthSrc: depth maps (white = near) made with Depth Anything V2;
 *   they drive the 2.5D mouse parallax and the splat fill where depth jumps.
 * baseSplit / revealSplit: x position (0..1) of the vertical seam in each image; both
 *   images are centred on their seam so the seams line up on screen.
 */
export default function RevealPlane({
  baseSrc,
  revealSrc,
  baseDepthSrc = "/mask-reveal/base-depth.png",
  revealDepthSrc = "/mask-reveal/reveal-depth.png",
  pointer,
  threshold = 0.1,
  fluid,
  spillDuration = 2.2,
  baseSplit = 964 / 1920,
  revealSplit = 788.5 / 1672,
  headings = DEFAULT_HEADINGS,
  onSpillStart,
  sharpen = 0.35,
}) {
  const { gl, size } = useThree();
  const [baseTex, revealTex, baseDepthTex, revealDepthTex] = useTexture(
    [baseSrc, revealSrc, baseDepthSrc, revealDepthSrc],
    (loaded) => loaded.forEach(prepareTexture)
  );

  const simRef = useRef(null);
  const textRef = useRef(null); // { a, b, family, ready, time, done }
  const materialRef = useRef(null);
  const state = useRef({
    clip: new THREE.Vector2(),
    parallax: new THREE.Vector2(),
    intro: 0,
    time: 0,
    swap: 0,
    clickId: 0,
    queued: null,
    spill: { active: false, t: 0, center: new THREE.Vector2(), seed: 0 },
  });

  useEffect(() => {
    const sim = new FluidSim(fluid);
    simRef.current = sim;
    return () => {
      simRef.current = null;
      sim.dispose();
    };
  }, [fluid]);

  useEffect(() => {
    simRef.current?.resize(gl, size.width, size.height);
  }, [gl, size.width, size.height, fluid]);

  // Heading canvases: wait for the web font, then draw at the frame's pixel size.
  useEffect(() => {
    const text = { a: createHeading(), b: createHeading(), family: "sans-serif", ready: false, time: 0, done: false };
    textRef.current = text;
    let cancelled = false;
    const family = headingFontFamily();
    document.fonts.load(`900 64px ${family}`).finally(() => {
      if (cancelled) return;
      text.family = family;
      text.ready = true;
    });
    return () => {
      cancelled = true;
      textRef.current = null;
      text.a.texture.dispose();
      text.b.texture.dispose();
    };
  }, []);

  // Redraw (final state) when the frame resizes or the copy changes.
  useEffect(() => {
    const text = textRef.current;
    if (!text) return;
    text.dirty = true;
  }, [size.width, size.height, headings]);

  useFrame((_, delta) => {
    const sim = simRef.current;
    const mat = materialRef.current;
    if (!sim || !mat) return;

    const s = state.current;
    const p = pointer.current;
    const dt = Math.min(delta, 1 / 20);

    // Nothing is revealed until the pointer actually moves.
    if (p.moved) s.clip.set(p.x * 2 - 1, p.y * 2 - 1);
    sim.update(gl, delta, p.moved ? s.clip : null);

    s.intro += (1 - s.intro) * (1 - Math.pow(0.15, dt));
    s.time += dt;

    // Click -> spill the hidden image from that point. A click during a spill
    // is kept and fires the moment the current one lands.
    if (p.clickId !== s.clickId) {
      s.clickId = p.clickId;
      s.queued = { x: p.clickX, y: p.clickY };
    }
    if (!s.spill.active && s.queued) {
      const { x, y } = s.queued;
      s.queued = null;
      s.spill.active = true;
      s.spill.t = 0;
      s.spill.center.set(x, y);
      s.spill.seed = Math.random() * 100;
      onSpillStart?.(s.swap === 0 ? "reveal" : "base");
    }
    let spillProgress = 0;
    if (s.spill.active) {
      s.spill.t = Math.min(1, s.spill.t + dt / spillDuration);
      spillProgress = spillEase(s.spill.t);
      if (s.spill.t >= 1) {
        // Screen is fully covered: the spilled image becomes the new top layer.
        // The shader XORs cursor and spill masks, so this swap is seamless.
        s.spill.active = false;
        s.swap = 1 - s.swap;
        spillProgress = 0;
      }
    }
    const ease = 1 - Math.pow(0.02, dt);
    if (p.moved) {
      s.parallax.x += ((p.x - 0.5) * 2 - s.parallax.x) * ease;
      s.parallax.y += ((p.y - 0.5) * 2 - s.parallax.y) * ease;
    }

    const text = textRef.current;
    if (text?.ready) {
      const animating = !text.done;
      if (animating) {
        text.time += dt;
        text.done = introDone(headings.base, text.time) && introDone(headings.reveal, text.time);
      }
      if (animating || text.dirty) {
        const opts = { width: size.width, height: size.height, dpr: gl.getPixelRatio(), family: text.family, time: text.time };
        drawHeading(text.a, headings.base, opts);
        drawHeading(text.b, headings.reveal, opts);
        text.dirty = false;
      }
    }

    const c = mat.uniforms;
    c.uTextA.value = text?.a.texture ?? EMPTY;
    c.uTextB.value = text?.b.texture ?? EMPTY;
    c.uVelocity.value = sim.texture;
    c.uBase.value = baseTex;
    c.uReveal.value = revealTex;
    c.uDepthA.value = baseDepthTex;
    c.uDepthB.value = revealDepthTex;
    c.uBaseSize.value.set(baseTex.image.width, baseTex.image.height);
    c.uRevealSize.value.set(revealTex.image.width, revealTex.image.height);
    c.uRes.value.set(size.width, size.height);
    c.uThreshold.value = threshold;
    c.uIntro.value = s.intro;
    c.uParallax.value.copy(s.parallax);
    c.uTime.value = s.time;
    c.uSwap.value = s.swap;
    c.uSpillCenter.value.copy(s.spill.center);
    c.uSpillProgress.value = spillProgress;
    c.uSpillSeed.value = s.spill.seed;
    c.uFocus.value.set(baseSplit, revealSplit);
    const layoutKey = `${size.width}x${size.height}:${baseSplit}:${revealSplit}`;
    if (s.layoutKey !== layoutKey) {
      s.layoutKey = layoutKey;
      s.layout = imageLayout(size.width / size.height, [
        { aspect: baseTex.image.width / baseTex.image.height, focus: baseSplit },
        { aspect: revealTex.image.width / revealTex.image.height, focus: revealSplit },
      ]);
    }
    c.uZoom.value = s.layout.zoom;
    c.uSplitX.value = s.layout.splitX;
    c.uSharpen.value = sharpen;
  });

  return (
    <mesh frustumCulled={false}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial
        ref={materialRef}
        vertexShader={quadVertex}
        fragmentShader={compositeFragment}
        depthTest={false}
        depthWrite={false}
        uniforms={{
          uBase: { value: null },
          uReveal: { value: null },
          uVelocity: { value: null },
          uRes: { value: new THREE.Vector2(1, 1) },
          uBaseSize: { value: new THREE.Vector2(1, 1) },
          uRevealSize: { value: new THREE.Vector2(1, 1) },
          uParallax: { value: new THREE.Vector2() },
          uThreshold: { value: 0.1 },
          uIntro: { value: 0 },
          uTime: { value: 0 },
          uSwap: { value: 0 },
          uSpillCenter: { value: new THREE.Vector2(0.5, 0.5) },
          uSpillProgress: { value: 0 },
          uSpillSeed: { value: 0 },
          uFocus: { value: new THREE.Vector2(0.5, 0.5) },
          uDepthA: { value: null },
          uDepthB: { value: null },
          uZoom: { value: 1 },
          uSplitX: { value: 0.5 },
          uSharpen: { value: 0.35 },
          uTextA: { value: null },
          uTextB: { value: null },
        }}
      />
    </mesh>
  );
}
