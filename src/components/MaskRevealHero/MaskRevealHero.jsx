"use client";

import { Suspense, useEffect, useRef } from "react";
import { Canvas } from "@react-three/fiber";
import gsap from "gsap";
import RevealPlane from "./RevealPlane";
import styles from "./MaskRevealHero.module.css";

/**
 * Full-viewport hero: one image on top, a second one revealed through a
 * liquid, cursor-driven mask with a fading trail. The images cover the whole
 * screen, with both split lines kept together (see imageLayout in RevealPlane).
 *
 * On portrait phones and tablets the stage is laid out landscape and turned 90deg
 * (see MaskRevealHero.module.css), so the wide artwork shows in full when the
 * device is held sideways. Text inside the stage uses container queries (@3xl =
 * 768px of stage width) instead of viewport breakpoints, so it follows the stage.
 */
const ROTATE_QUERY = "(orientation: portrait) and (any-pointer: coarse)"; // keep in sync with the CSS

// Pointer -> uv inside the stage (0..1, y up), undoing the 90deg turn when rotated.
function stageUv(e, stage, rotated) {
  const r = stage.getBoundingClientRect();
  if (rotated) {
    return { x: (e.clientY - r.top) / r.height, y: (e.clientX - r.left) / r.width };
  }
  return { x: (e.clientX - r.left) / r.width, y: 1 - (e.clientY - r.top) / r.height };
}

export default function MaskRevealHero({
  baseSrc = "/mask-reveal/base.jpg",
  revealSrc = "/mask-reveal/reveal.jpg",
  // Played when a spill starts: revealSound when spilling to the Doom image,
  // baseSound when spilling back to Iron Man. Missing files are skipped silently.
  baseSound = "/mask-reveal/audio/ironman.mp3",
  revealSound = "/mask-reveal/audio/doom.mp3",
  volume = 0.8,
}) {
  const rootRef = useRef(null);
  const frameRef = useRef(null);
  const cursorRef = useRef(null);
  const soundsRef = useRef(null);

  useEffect(() => {
    const make = (src) => {
      const a = new Audio(src);
      a.preload = "auto";
      a.volume = volume;
      return a;
    };
    const sounds = { base: make(baseSound), reveal: make(revealSound) };
    soundsRef.current = sounds;
    return () => {
      soundsRef.current = null;
      for (const a of Object.values(sounds)) {
        a.pause();
        a.src = "";
      }
    };
  }, [baseSound, revealSound, volume]);

  // The click that starts a spill counts as the user gesture, so playback is allowed.
  const playSpillSound = (target) => {
    const sounds = soundsRef.current;
    if (!sounds) return;
    const other = target === "reveal" ? sounds.base : sounds.reveal;
    other.pause(); // a new spill cuts the previous character's line
    const a = sounds[target];
    a.currentTime = 0;
    a.play().catch(() => {});
  };
  const pointer = useRef({
    x: 0.5,
    y: 0.5,
    inside: false,
    moved: false,
    clickId: 0,
    clickX: 0.5,
    clickY: 0.5,
  });

  useEffect(() => {
    const root = rootRef.current;
    const frame = frameRef.current;
    const cursor = cursorRef.current;
    const rotateMq = window.matchMedia(ROTATE_QUERY);
    const xTo = gsap.quickTo(cursor, "x", { duration: 0.45, ease: "power3.out" });
    const yTo = gsap.quickTo(cursor, "y", { duration: 0.45, ease: "power3.out" });

    const onMove = (e) => {
      const touch = e.pointerType === "touch";
      const r = root.getBoundingClientRect();
      const lx = e.clientX - r.left;
      const ly = e.clientY - r.top;
      const inside = lx >= 0 && ly >= 0 && lx <= r.width && ly <= r.height;
      const p = pointer.current;
      const uv = stageUv(e, frame, rotateMq.matches);
      p.x = uv.x;
      p.y = uv.y;
      p.inside = inside;
      p.moved = true;
      if (touch) return; // no hover ring on touch screens
      xTo(lx);
      yTo(ly);
      gsap.to(cursor, { autoAlpha: inside ? 1 : 0, scale: inside ? 1 : 0.4, duration: 0.3 });
    };
    // "click" (not pointerdown) so on touch screens only a tap spills; a drag
    // just moves the fluid.
    const onClick = (e) => {
      const p = pointer.current;
      const uv = stageUv(e, frame, rotateMq.matches);
      p.clickX = Math.min(1, Math.max(0, uv.x));
      p.clickY = Math.min(1, Math.max(0, uv.y));
      p.clickId += 1;
      if (e.pointerType !== "touch") {
        gsap.fromTo(cursor, { scale: 1.8 }, { scale: 1, duration: 0.6, ease: "expo.out" });
      }
    };
    const onLeave = () => {
      pointer.current.inside = false;
      gsap.to(cursor, { autoAlpha: 0, scale: 0.4, duration: 0.3 });
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    root.addEventListener("click", onClick);
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      root.removeEventListener("click", onClick);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.from("[data-reveal-fade]", { autoAlpha: 0, duration: 1, delay: 0.9, stagger: 0.1 });
    }, rootRef);
    return () => ctx.revert();
  }, []);

  return (
    <section
      ref={rootRef}
      className="relative h-svh w-full cursor-none touch-none select-none overflow-hidden bg-black text-white"
    >
      {/* Stage: full screen, or turned to landscape on portrait touch screens */}
      <div ref={frameRef} className={`${styles.stage} @container`}>
        <Canvas
          className="!absolute inset-0"
          flat
          linear
          dpr={[1, 2]}
          // offsetSize: measure the layout size, not the rotated bounding box.
          resize={{ offsetSize: true }}
          gl={{ antialias: false, alpha: false, powerPreference: "high-performance" }}
        >
          <Suspense fallback={null}>
            <RevealPlane
              baseSrc={baseSrc}
              revealSrc={revealSrc}
              pointer={pointer}
              onSpillStart={playSpillSound}
            />
          </Suspense>
        </Canvas>

        {/* Headings are drawn in WebGL (see headingTexture.js) so the reveal clips them.
            This copy is for screen readers only. */}
        <h1 className="sr-only">Tony Stark / Victor Von Doom</h1>

        {/* Wide stage (@3xl): bottom-right with the WebGL heading's 40px inset, so the two
            share a baseline. On a narrow stage there isn't room beside the heading, so it
            moves to the top-right corner. */}
        <p
          data-reveal-fade
          className="pointer-events-none absolute right-5 top-5 font-sans text-sm font-medium leading-none tracking-tight text-white/90 @3xl:bottom-10 @3xl:right-10 @3xl:top-auto @3xl:text-xl"
        >
          &ldquo;New mask, same task&rdquo;
        </p>

        {/* Hint: top-centre on a wide stage; on a narrow one top-left on two short lines
            (no "it across") so it clears the quote. Touch screens get drag/tap wording. */}
        <p
          data-reveal-fade
          className="pointer-events-none absolute left-5 top-5 font-sans text-[10px] uppercase leading-relaxed tracking-[0.3em] text-white/70 @3xl:left-1/2 @3xl:top-10 @3xl:-translate-x-1/2 @3xl:whitespace-nowrap @3xl:text-xs @3xl:tracking-[0.35em]"
        >
          <span className="block @3xl:inline">
            <span className="[@media(hover:none)]:hidden">Move</span>
            <span className="hidden [@media(hover:none)]:inline">Drag</span> to reveal
          </span>
          <span className="hidden @3xl:inline"> &middot; </span>
          <span className="block @3xl:inline">
            <span className="[@media(hover:none)]:hidden">Click</span>
            <span className="hidden [@media(hover:none)]:inline">Tap</span> to spill
            <span className="hidden @3xl:inline"> it across</span>
          </span>
        </p>
      </div>

      {/* Custom cursor */}
      <div
        ref={cursorRef}
        className="pointer-events-none invisible absolute left-0 top-0 -ml-5 -mt-5 h-10 w-10 rounded-full border border-white/80 mix-blend-difference"
      />
    </section>
  );
}
