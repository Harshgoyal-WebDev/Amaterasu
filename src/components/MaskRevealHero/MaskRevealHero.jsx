"use client";

import { Suspense, useEffect, useRef } from "react";
import { Canvas } from "@react-three/fiber";
import gsap from "gsap";
import RevealPlane from "./RevealPlane";

/**
 * Full-viewport hero: one image on top, a second one revealed through a
 * liquid, cursor-driven mask with a fading trail.
 *
 * Letterboxed: black bars top and bottom leave a 16:9 (1920x1080) frame in the
 * middle. On screens already wider than 16:9 the bars keep a slim minimum so the
 * cinematic framing stays. On tall screens the bars are capped at 12% of the height
 * each, except that the frame never gets taller than 4:5: on a phone a taller frame
 * would crop the wide split-face artwork down to a thin strip around the seam.
 */
const BAR_HEIGHT =
  "clamp(2.5rem, calc((100svh - 56.25vw) / 2), max(12svh, calc((100svh - 125vw) / 2)))";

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
    const xTo = gsap.quickTo(cursor, "x", { duration: 0.45, ease: "power3.out" });
    const yTo = gsap.quickTo(cursor, "y", { duration: 0.45, ease: "power3.out" });

    const onMove = (e) => {
      const touch = e.pointerType === "touch";
      const r = root.getBoundingClientRect();
      const lx = e.clientX - r.left;
      const ly = e.clientY - r.top;
      const inside = lx >= 0 && ly >= 0 && lx <= r.width && ly <= r.height;
      // The fluid lives in the letterboxed frame, so map the pointer to it.
      const f = frame.getBoundingClientRect();
      const p = pointer.current;
      p.x = (e.clientX - f.left) / f.width;
      p.y = 1 - (e.clientY - f.top) / f.height;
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
      const f = frame.getBoundingClientRect();
      const p = pointer.current;
      p.clickX = Math.min(1, Math.max(0, (e.clientX - f.left) / f.width));
      p.clickY = Math.min(1, Math.max(0, 1 - (e.clientY - f.top) / f.height));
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
      style={{ "--bar": BAR_HEIGHT }}
      className="relative h-svh w-full cursor-none touch-none select-none overflow-hidden bg-black text-white"
    >
      {/* 16:9 frame between the bars */}
      <div
        ref={frameRef}
        className="absolute inset-x-0 top-[var(--bar)] bottom-[var(--bar)] overflow-hidden"
      >
        <Canvas
          className="!absolute inset-0"
          flat
          linear
          dpr={[1, 2]}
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

        {/* From md up: bottom-right with the WebGL heading's 40px inset, so the two share
            a baseline. On phones there isn't room beside the heading, so it moves to the
            top-right corner. */}
        <p
          data-reveal-fade
          className="pointer-events-none absolute right-5 top-5 font-sans text-sm font-medium leading-none tracking-tight text-white/90 md:bottom-10 md:right-10 md:top-auto md:text-xl"
        >
          &ldquo;New mask, same task&rdquo;
        </p>
      </div>

      {/* Letterbox bars */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[var(--bar)] bg-black"
      />
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 flex h-[var(--bar)] items-center justify-center bg-black"
      >
        <p
          data-reveal-fade
          className="px-5 text-center font-sans text-[10px] uppercase tracking-[0.3em] text-white/60 md:text-xs md:tracking-[0.35em]"
        >
          <span className="[@media(hover:none)]:hidden">Move to reveal &middot; Click to spill it across</span>
          <span className="hidden [@media(hover:none)]:inline">Drag to reveal &middot; Tap to spill it across</span>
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
