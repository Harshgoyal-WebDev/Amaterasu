"use client";

import { useEffect } from "react";
import { useLenis } from "lenis/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ISLAND, JOURNEY, REDUCED_MOTION_QUERY, VOID, WARP } from "../config";
import { crossingProgress, curve, island, marks, pace, pathLength, progressAtZ, progressOf, sampleJourney, screens, streamUAt } from "../canvas/journey/journeyPath";
import { heroState } from "../state";

gsap.registerPlugin(ScrollTrigger);
// Mobile URL-bar show/hide shouldn't re-measure the journey mid-scroll.
ScrollTrigger.config({ ignoreMobileResize: true });

const smooth = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;

/* Stage markers in scroll progress, derived from the actual path. */
const P_TUNNEL_IN = progressAtZ(-11.2); // camera inside the opening: the void starts to brighten
const P_HERO_OUT = progressAtZ(-16.5); // back wall 2 m behind the camera: corridor hidden
const P_VOID = P_HERO_OUT + screens(0.4325); // lights / fog fully switched to the void
const [A0, A1] = JOURNEY.stages.approach.map(screens);
const P_EMERGE = progressOf("emerge");
const P_STOP = progressOf("stop"); // in front of the boulder: scroll locks here until it breaks
// chapter 02: out of the tunnel, the island reveal, the stream, the contact portal
const P_TUBE_END = progressOf("tubeEnd");
const P_EXIT = progressOf("exit");
const P_FLARE = progressOf("flare");
const WARP_HALF = screens(WARP.halfWidth);
/** Scroll progress where the camera breaks the pond's surface (the dive at the end). */
const P_SURFACE = (() => {
  const v = curve.getPointAt(0);
  let lo = progressOf("corridorEnd");
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    curve.getPointAt(pace(mid), v);
    if (v.y > island.water) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
})();
// autoscroll from just past the rim (the tunnel is on screen from here)
const P_AUTO_FROM = crossingProgress + screens(0.1384);
const TRIGGER_ID = "portal-journey";
const BOULDER_NEAR = 70 / pathLength; // the boulder (and its fragments) are drawn within 70 m of it

/**
 * Write the whole journey state for scroll progress p. Pure function of p
 * (+ whether the boulder has broken): scrolling back up reverses everything.
 */
function applyJourney(p, motion) {
  const j = heroState.journey;
  const fx = heroState.fx;
  const E = JOURNEY.effects;
  j.progress = p;
  const { s, bank } = sampleJourney(p, heroState.camera.position, heroState.camera.target);
  heroState.camera.bank = bank * motion;

  // which worlds are drawn (and simulated)
  j.hero = p < P_HERO_OUT;
  // the rock tunnel: glimpsed through the portal from the start; left behind past its exit
  j.tunnel = p < P_EXIT + screens(1.2);
  j.reveal = smooth(P_TUNNEL_IN, crossingProgress + WARP_HALF * 0.5, p); // dim → full void
  // chapter 02: the island's world takes over as the dive levels out
  j.island = smooth(P_TUBE_END - screens(0.5), P_EXIT + screens(0.3), p);
  j.islandVisible = p > P_TUBE_END - screens(0.8);
  j.islandReveal = smooth(P_EXIT - screens(0.6), P_FLARE, p);
  heroState.island.u = streamUAt(s);
  // under the pond's surface (the end): fog, light and sound change
  const camAlt = heroState.camera.position.y - island.water;
  j.underwater = j.island > 0.5 ? smooth(0.25, -0.5, camAlt) : 0;
  heroState.island.contact = smooth(1 - screens(2.6), 1 - screens(0.35), p);
  heroState.camera.fovScale = 1 + (ISLAND.fov - 1) * j.island;
  j.motionFx = motion;
  j.boulder = Math.abs(s - marks.stop) < BOULDER_NEAR;
  j.void = smooth(P_HERO_OUT, P_VOID, p);
  // settling in front of the boulder, then easing away again once it has burst
  j.arrival = smooth(P_EMERGE, P_STOP, p) * (1 - smooth(P_STOP + screens(0.0692), P_STOP + screens(0.865), p));
  j.arrived = Math.abs(p - P_STOP) < screens(0.0692);

  // portal crossing: a short bell around the moment we pass the rim
  const d = Math.abs(p - crossingProgress) / WARP_HALF;
  j.warp = (d < 1 ? 1 - d * d * (3 - 2 * d) : 0) * motion;
  // ...and a softer ripple of it as the camera breaks the pond's surface
  const ds = Math.abs(p - P_SURFACE) / (WARP_HALF * 0.8);
  j.warp = Math.max(j.warp, (ds < 1 ? 1 - ds * ds * (3 - 2 * ds) : 0) * 0.55 * motion);

  // hero energy: awakens during the approach (no glow pump at the crossing)
  const awaken = smooth(A0 + screens(0.692), A1, p);
  fx.awaken = awaken * E.awaken;
  fx.mist = lerp(1, E.mist, awaken);
  fx.waterIntensity = lerp(1, E.water, awaken);
  fx.glowIntensity = lerp(1, E.glowAwaken, smooth(A0, A1, p));
  fx.ambient = lerp(1, JOURNEY.ambientAfterPortal, j.void) * (1 - j.island); // the island has its own light

  // cursor parallax: calmer while falling, a little back at the boulder and on the island
  const parallax = lerp(lerp(1, VOID.parallax, smooth(A1, P_HERO_OUT, p)), JOURNEY.parallax.arrival, j.arrival);
  heroState.camera.parallax = lerp(parallax, JOURNEY.parallax.island, j.island);
}

/**
 * The scroll journey (see JOURNEY in config.js): one timeline, scrubbed by
 * one ScrollTrigger over the tall journey section (the canvas stage inside
 * it is sticky; Lenis drives the scroll). The timeline tweens a single
 * progress value; everything else is derived from it in `applyJourney`.
 *
 * Reduced motion keeps the journey (it is the content) but without the
 * crossing distortion, banking or autoscroll.
 */
export default function usePortalJourney(sectionRef) {
  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const fx = heroState.fx;
    const rest = { ...fx };
    const mm = gsap.matchMedia();

    mm.add({ reduce: REDUCED_MOTION_QUERY, full: `not all and ${REDUCED_MOTION_QUERY}` }, (context) => {
      const motion = context.conditions.reduce ? 0 : 1;
      const state = { p: 0 };
      applyJourney(0, motion);

      const tl = gsap.timeline({
        defaults: { ease: "none" },
        scrollTrigger: {
          id: TRIGGER_ID,
          trigger: section,
          start: "top top",
          end: "bottom bottom",
          scrub: context.conditions.reduce ? true : JOURNEY.scrub,
          invalidateOnRefresh: true,
        },
      });
      tl.to(state, { p: 1, duration: 1, onUpdate: () => applyJourney(state.p, motion) });

      return () => {
        Object.assign(fx, rest);
        applyJourney(0, 0);
      };
    });

    return () => mm.revert();
  }, [sectionRef]);

  useBoulderLock();
  useTunnelAutoScroll();
}

/** Scroll position (px) of a journey progress value. */
function scrollOf(p) {
  const st = ScrollTrigger.getById(TRIGGER_ID);
  return st ? st.start + (st.end - st.start) * p : null;
}

/**
 * The boulder is a hard stop: until it has burst, the page can't be scrolled
 * past it (wheel input that would pass it glides into the stop instead;
 * native scrolling — touch, scrollbar — is clamped). Scrolling back up is
 * always free. Once `heroState.journey.broken`, the stop is gone.
 */
function useBoulderLock() {
  const lenis = useLenis();
  useEffect(() => (lenis ? installBoulderLock(lenis) : undefined), [lenis]);
  useJumpTo(lenis);
}

/**
 * Tuning aid: `?at=<screens>` opens the page that many screens into the
 * journey (e.g. `?at=26` → the first project door). Past the boulder, it
 * counts as broken.
 */
function useJumpTo(lenis) {
  useEffect(() => {
    if (!lenis) return;
    const at = parseFloat(new URLSearchParams(window.location.search).get("at"));
    if (!Number.isFinite(at)) return;
    const id = setTimeout(() => {
      const p = Math.min(Math.max(at / JOURNEY.scrollLength, 0), 1);
      if (p > P_STOP + screens(0.05)) heroState.journey.broken = true;
      ScrollTrigger.refresh();
      const y = scrollOf(p);
      if (y !== null) lenis.scrollTo(y, { immediate: true, force: true });
    }, 400);
    return () => clearTimeout(id);
  }, [lenis]);
}

function installBoulderLock(lenis) {
  const previous = lenis.options.virtualScroll;
  lenis.options.virtualScroll = (data) => {
    if (heroState.journey.broken || data.deltaY <= 0) return true;
    const stop = scrollOf(P_STOP);
    if (stop === null || lenis.targetScroll + data.deltaY <= stop) return true;
    if (lenis.targetScroll < stop - 0.5) lenis.scrollTo(stop, { programmatic: false }); // ease into the stop
    data.event.preventDefault?.();
    return false;
  };
  const clamp = () => {
    if (heroState.journey.broken) return;
    const stop = scrollOf(P_STOP);
    if (stop !== null && lenis.scroll > stop + 1) lenis.scrollTo(stop, { immediate: true, force: true });
  };
  lenis.on("scroll", clamp);
  return () => {
    lenis.options.virtualScroll = previous;
    lenis.off("scroll", clamp);
  };
}

/**
 * Inside the tunnel, stopping lets the fall carry on: after a short pause
 * the page glides (via Lenis) on to the boulder — and, once it has burst, on
 * to the end of the tunnel. Any scroll input — wheel, touch, keys, scrollbar
 * — hands control straight back; stop again and it resumes. Off for reduced
 * motion.
 */
function useTunnelAutoScroll() {
  const lenis = useLenis();

  useEffect(() => {
    if (!lenis || !JOURNEY.autoScroll.enabled || window.matchMedia(REDUCED_MOTION_QUERY).matches) return;
    const A = JOURNEY.autoScroll;
    let auto = false;
    let lastInput = performance.now();

    // Wheel: Lenis applies it and replaces the glide by itself — just hand
    // control back (stopping here would throw the user's wheel away).
    const onWheel = () => {
      lastInput = performance.now();
      auto = false;
    };
    // Touch / keys / scrollbar scroll natively and would fight the glide: stop it.
    const cancel = () => {
      lastInput = performance.now();
      if (!auto) return;
      auto = false;
      lenis.scrollTo(lenis.scroll, { immediate: true, force: true });
    };
    // native scrolling (scrollbar drag, keyboard paging) counts as input too;
    // Lenis' own smoothing tail after a wheel does not
    const onScroll = () => {
      if (!auto && lenis.isScrolling === "native") lastInput = performance.now();
    };
    const tick = () => {
      if (auto) return;
      const st = ScrollTrigger.getById(TRIGGER_ID);
      if (!st || performance.now() - lastInput < A.delay * 1000 || Math.abs(lenis.velocity) > 1.5) return;
      const p = st.progress;
      if (p <= P_AUTO_FROM) return;
      let to;
      const broken = heroState.journey.broken;
      // once it has burst there is no stop any more: from anywhere (even
      // scrolled back above where it stood) the glide runs on down the tube
      if (broken && p < P_TUBE_END - screens(0.05)) to = P_TUBE_END; // (the tunnel only: the island is scrolled by hand)
      else if (!broken && p < P_STOP - screens(0.0519)) to = P_STOP; // on to the boulder
      else return;
      const target = st.start + (st.end - st.start) * to;
      const screens = Math.abs(target - lenis.scroll) / window.innerHeight;
      auto = true;
      lenis.scrollTo(target, {
        duration: Math.max(0.6, screens / A.screensPerSecond),
        easing: (t) => 0.5 - 0.5 * Math.cos(Math.PI * t), // gentle start and landing
        onComplete: () => {
          auto = false;
          lastInput = performance.now();
        },
      });
    };

    const input = { passive: true };
    window.addEventListener("wheel", onWheel, input);
    window.addEventListener("touchstart", cancel, input);
    window.addEventListener("pointerdown", cancel, input);
    window.addEventListener("keydown", cancel);
    lenis.on("scroll", onScroll);
    gsap.ticker.add(tick);
    return () => {
      window.removeEventListener("wheel", onWheel, input);
      window.removeEventListener("touchstart", cancel, input);
      window.removeEventListener("pointerdown", cancel, input);
      window.removeEventListener("keydown", cancel);
      lenis.off("scroll", onScroll);
      gsap.ticker.remove(tick);
    };
  }, [lenis]);
}

