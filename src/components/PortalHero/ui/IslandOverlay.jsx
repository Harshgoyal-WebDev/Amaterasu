"use client";

import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { useLenis } from "lenis/react";
import { CONTACT, PROJECTS } from "../content";
import { doorPlacements } from "../canvas/island/islandShape";
import { doorFocus, heroState } from "../state";

const pad = (n) => String(n).padStart(2, "0");
const smooth = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/** How present door i's caption is with the camera `u` metres down the stream. */
const captionAt = (i, u) => {
  const du = doorPlacements[i].u;
  return smooth(du - 34, du - 24, u) * (1 - smooth(du - 3, du + 4, u));
};

/**
 * The island's words, in HTML over the canvas:
 *   - a small caption for the project whose door the camera is approaching;
 *   - the close-up panel when a door is clicked: the camera turns to the
 *     door (heroState.island.focusAmount, tweened here), scrolling pauses,
 *     and the project's content shows beside it — Esc, "Back" or a click on
 *     the scene return to the island;
 *   - the contact words at the end.
 * Driven from heroState on GSAP's ticker — styles only, no React re-render per
 * frame (just when the project changes).
 */
export default function IslandOverlay() {
  const caption = useRef(null);
  const contact = useRef(null);
  const contactLink = useRef(null);
  const panel = useRef(null);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(-1);
  const lenis = useLenis();

  // the close-up: tween the camera to the door and back; pause scrolling meanwhile
  useEffect(
    () =>
      doorFocus.subscribe((i) => {
        setOpen(i);
        gsap.killTweensOf(heroState.island);
        if (i >= 0) {
          heroState.island.focus = i;
          lenis?.stop();
          gsap.to(heroState.island, { focusAmount: 1, duration: 1.6, ease: "power3.inOut" });
        } else {
          lenis?.start();
          gsap.to(heroState.island, {
            focusAmount: 0,
            duration: 1.3,
            ease: "power3.inOut",
            onComplete: () => {
              heroState.island.focus = -1;
            },
          });
        }
      }),
    [lenis],
  );
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") doorFocus.close();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      doorFocus.close();
    };
  }, []);

  useEffect(() => {
    let shown = 0;
    const last = { c: -1, k: -1, f: -1 };
    const tick = () => {
      const u = heroState.island.u;
      const f = heroState.island.focusAmount;
      // the nearest upcoming door's caption (gone while a door is open)
      let best = 0;
      let alpha = 0;
      for (let i = 0; i < doorPlacements.length; i++) {
        const a = captionAt(i, u);
        if (a > alpha) {
          alpha = a;
          best = i;
        }
      }
      if (alpha > 0.01 && best !== shown) {
        shown = best;
        setActive(best);
      }
      alpha *= 1 - f;
      const k = heroState.island.contact;
      if (Math.abs(alpha - last.c) > 0.002 && caption.current) {
        const el = caption.current;
        el.style.opacity = alpha.toFixed(3);
        el.style.transform = `translate3d(0, ${((1 - alpha) * 14).toFixed(1)}px, 0)`;
        el.style.visibility = alpha > 0.005 ? "visible" : "hidden";
        el.style.pointerEvents = alpha > 0.6 ? "auto" : "none";
        last.c = alpha;
      }
      // the close-up panel follows the camera's turn
      if (Math.abs(f - last.f) > 0.002 && panel.current) {
        const el = panel.current;
        const p = smooth(0.35, 1, f);
        el.style.opacity = p.toFixed(3);
        el.style.transform = `translate3d(${((1 - p) * 40).toFixed(1)}px, 0, 0)`;
        el.style.visibility = p > 0.005 ? "visible" : "hidden";
        el.style.pointerEvents = p > 0.6 ? "auto" : "none";
        last.f = f;
      }
      if (Math.abs(k - last.k) > 0.002 && contact.current) {
        const el = contact.current;
        el.style.opacity = k.toFixed(3);
        el.style.transform = `translate3d(0, ${((1 - k) * 18).toFixed(1)}px, 0)`;
        el.style.filter = k < 0.999 ? `blur(${((1 - k) * 6).toFixed(1)}px)` : "none";
        el.style.visibility = k > 0.005 ? "visible" : "hidden";
        // (the words never block the canvas: the cube under them is stirred by the cursor)
        if (contactLink.current) contactLink.current.style.pointerEvents = k > 0.7 ? "auto" : "none";
        last.k = k;
      }
    };
    gsap.ticker.add(tick);
    return () => gsap.ticker.remove(tick);
  }, []);

  const project = PROJECTS[active] ?? PROJECTS[0];
  // the caption sits across the stream from its door (never over it)
  const side = -(doorPlacements[active]?.side ?? -1);
  const focused = PROJECTS[open >= 0 ? open : heroState.island.focus] ?? null;
  const focusIndex = open >= 0 ? open : Math.max(heroState.island.focus, 0);

  return (
    <div className="pointer-events-none absolute inset-0 z-2 font-sans text-[#E4D5FF]">
      {project && (
        <div
          ref={caption}
          className={`absolute bottom-8 max-w-[22rem] px-6 md:bottom-12 md:px-12 ${side < 0 ? "left-0" : "right-0 md:text-right"}`}
          style={{ opacity: 0, visibility: "hidden" }}
        >
          <div className={`mb-4 flex items-center gap-3 text-[10px] uppercase tracking-[0.35em] text-[#B58BFF] ${side < 0 ? "" : "md:justify-end"}`}>
            <span>Project {pad(active + 1)}</span>
            <span className="h-px w-10 bg-[#B58BFF]/40" />
            <span className="text-[#B58BFF]/60">{pad(PROJECTS.length)}</span>
          </div>
          <h3 className="text-3xl font-light leading-none tracking-tight text-[#F3ECFF] md:text-[2.6rem]">{project.name}</h3>
          <p className="mt-4 text-sm leading-relaxed text-[#E4D5FF]/70">{project.description}</p>
          <ul className={`mt-4 flex flex-wrap gap-2 ${side < 0 ? "" : "md:justify-end"}`}>
            {project.tags.map((tag) => (
              <li key={tag} className="rounded-full border border-[#B58BFF]/25 bg-[#180B35]/40 px-3 py-1 text-[11px] tracking-wide text-[#E4D5FF]/80 backdrop-blur-sm">
                {tag}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => doorFocus.open(active)}
            className="group mt-6 inline-flex items-center gap-3 text-[11px] uppercase tracking-[0.3em] text-[#E4D5FF] transition-colors hover:text-white"
          >
            Open the door
            <span className="grid h-7 w-7 place-items-center rounded-full border border-[#E4D5FF]/35 transition-transform duration-300 group-hover:translate-x-1 group-hover:border-[#E4D5FF]/70">
              →
            </span>
          </button>
        </div>
      )}

      {/* the close-up: the project's content beside its door */}
      <aside
        ref={panel}
        aria-hidden={open < 0}
        className="absolute inset-x-0 bottom-0 max-h-[56vh] overflow-y-auto bg-gradient-to-t from-[#030208]/95 via-[#030208]/80 to-transparent px-6 pb-10 pt-16 md:inset-y-0 md:left-auto md:right-0 md:flex md:max-h-none md:w-[min(460px,42vw)] md:flex-col md:justify-center md:bg-gradient-to-l md:px-12 md:pb-0 md:pt-0"
        style={{ opacity: 0, visibility: "hidden" }}
      >
        {focused && (
          <>
            <button
              type="button"
              onClick={() => doorFocus.close()}
              className="group mb-10 inline-flex w-fit items-center gap-3 text-[10px] uppercase tracking-[0.35em] text-[#E4D5FF]/70 transition-colors hover:text-white"
            >
              <span className="grid h-7 w-7 place-items-center rounded-full border border-[#E4D5FF]/30 transition-transform duration-300 group-hover:-translate-x-1">←</span>
              Back to the island
            </button>
            <div className="mb-5 flex items-center gap-3 text-[10px] uppercase tracking-[0.35em] text-[#B58BFF]">
              <span>Project {pad(focusIndex + 1)}</span>
              <span className="h-px w-10 bg-[#B58BFF]/40" />
              <span className="text-[#B58BFF]/60">{pad(PROJECTS.length)}</span>
            </div>
            <h2 className="text-4xl font-light leading-[1.02] tracking-tight text-[#F3ECFF] md:text-[3.4rem]">{focused.name}</h2>
            <p className="mt-6 text-[15px] leading-relaxed text-[#E4D5FF]/75">{focused.description}</p>
            {focused.details?.length > 0 && (
              <ul className="mt-7 space-y-3">
                {focused.details.map((line) => (
                  <li key={line} className="flex gap-4 text-sm leading-relaxed text-[#E4D5FF]/65">
                    <span className="mt-[0.7em] h-px w-5 shrink-0 bg-[#B58BFF]/60" />
                    {line}
                  </li>
                ))}
              </ul>
            )}
            {focused.tags.length > 0 && (
              <ul className="mt-7 flex flex-wrap gap-2">
                {focused.tags.map((tag) => (
                  <li key={tag} className="rounded-full border border-[#B58BFF]/25 bg-[#180B35]/40 px-3 py-1 text-[11px] tracking-wide text-[#E4D5FF]/80">
                    {tag}
                  </li>
                ))}
              </ul>
            )}
            {focused.href ? (
              <a
                href={focused.href}
                className="group mt-10 inline-flex w-fit items-center gap-4 rounded-full border border-[#E4D5FF]/35 bg-[#180B35]/40 py-3 pl-6 pr-3 text-[11px] uppercase tracking-[0.3em] text-[#F3ECFF] transition-colors hover:border-[#E4D5FF]/70 hover:bg-[#873BFF]/25"
              >
                Visit project
                <span className="grid h-8 w-8 place-items-center rounded-full bg-[#E4D5FF] text-[#08051A] transition-transform duration-300 group-hover:translate-x-0.5">↗</span>
              </a>
            ) : (
              <p className="mt-10 text-[11px] uppercase tracking-[0.3em] text-[#E4D5FF]/45">Coming soon</p>
            )}
          </>
        )}
      </aside>

      <div
        ref={contact}
        className="pointer-events-none absolute inset-x-0 bottom-0 isolate flex flex-col items-center px-6 pb-[7vh] text-center"
        style={{ opacity: 0, visibility: "hidden" }}
      >
        {/* a soft dark backing: the words sit over the cube's light */}
        <div
          aria-hidden
          className="absolute inset-x-0 bottom-0 -z-10 h-[46vh]"
          style={{ background: "radial-gradient(60% 75% at 50% 85%, rgba(3,2,8,0.78), rgba(3,2,8,0.35) 55%, transparent 80%)" }}
        />
        <p className="text-[10px] uppercase tracking-[0.5em] text-[#B58BFF]">{CONTACT.eyebrow}</p>
        <h2 className="mt-4 text-3xl font-light leading-[1.08] tracking-tight text-[#F3ECFF] md:text-5xl">{CONTACT.title}</h2>
        <p className="mt-4 text-sm text-[#E4D5FF]/70 md:text-base">{CONTACT.subtitle}</p>
        <a
          ref={contactLink}
          href={CONTACT.href || undefined}
          aria-label={CONTACT.cta}
          aria-disabled={!CONTACT.href}
          title={CONTACT.href ? CONTACT.cta : "Set CONTACT.href in content.js"}
          className="group pointer-events-none mt-7 grid h-14 w-14 place-items-center rounded-full border border-[#E4D5FF]/40 bg-[#180B35]/30 text-lg text-[#F3ECFF] backdrop-blur-sm transition-all duration-300 hover:border-[#E4D5FF]/80 hover:bg-[#873BFF]/25"
        >
          <span className="transition-transform duration-300 group-hover:translate-x-0.5">→</span>
        </a>
      </div>
    </div>
  );
}
