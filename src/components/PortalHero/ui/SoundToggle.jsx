"use client";

import { useEffect, useRef, useState } from "react";
import { createPortalMusic } from "../audio/portalMusic";
import { heroState } from "../state";

const BARS = 14;
const STORE_KEY = "portal-sound";
const clamp01 = (v) => Math.min(Math.max(v, 0), 1);

const readPref = () => {
  try {
    return window.localStorage.getItem(STORE_KEY) === "on";
  } catch {
    return false;
  }
};
const writePref = (on) => {
  try {
    window.localStorage.setItem(STORE_KEY, on ? "on" : "off");
  } catch {
    // (private mode: just don't remember)
  }
};

/** What the score should do at this point of the journey (0..1 each). */
function journeyMix() {
  const j = heroState.journey;
  const isl = j.island;
  // (muffled under the pond's water)
  const open = clamp01(0.25 + heroState.fx.awaken * 0.25 + j.reveal * 0.5) * (1 - 0.75 * j.underwater);
  let pulse = j.void * (1 - 0.65 * j.arrival); // the fall's engine, hushed at the boulder
  pulse = pulse + (0.7 - pulse) * isl; // a calmer pulse over the island
  pulse *= 1 - 0.7 * heroState.island.contact; // and nearly still at the portal
  return { open, pulse: clamp01(pulse), space: clamp01(0.35 + 0.45 * j.void + 0.2 * isl) };
}

/**
 * Sound on/off (top right) with a live waveform. The Web Audio score is
 * created on the first click (browsers block audio until a gesture); once
 * turned on, it's remembered and resumes on the next click or key press.
 * While playing it follows the journey and booms at the big moments.
 */
export default function SoundToggle() {
  const [on, setOn] = useState(false);
  const music = useRef(null);
  const bars = useRef([]);

  const ensure = () => (music.current ??= createPortalMusic());
  const setSound = (next) => {
    if (next) ensure().start();
    else music.current?.stop();
    setOn(next);
    writePref(next);
  };

  // remembered "on": resume on the first gesture
  useEffect(() => {
    if (!readPref()) return;
    const resume = () => {
      setSound(true);
      window.removeEventListener("pointerdown", resume);
      window.removeEventListener("keydown", resume);
    };
    window.addEventListener("pointerdown", resume, { once: true });
    window.addEventListener("keydown", resume, { once: true });
    return () => {
      window.removeEventListener("pointerdown", resume);
      window.removeEventListener("keydown", resume);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // waveform + journey following + impacts
  useEffect(() => {
    let raf;
    let data;
    // (what has already happened doesn't boom when the sound comes on)
    const j0 = heroState.journey;
    const seen = { warp: j0.warp > 0.5, broken: j0.broken, island: j0.island > 0.5, contact: heroState.island.contact > 0.6 };
    const tick = (ms) => {
      const m = music.current;
      const j = heroState.journey;
      if (on && m) {
        m.setJourney(journeyMix());
        // the big moments (each once per pass)
        const events = [
          ["warp", j.warp > 0.5],
          ["broken", j.broken],
          ["island", j.island > 0.5],
          ["contact", heroState.island.contact > 0.6],
        ];
        for (const [key, now] of events) {
          if (now && !seen[key]) m.impact();
          seen[key] = now;
        }
        data ??= new Uint8Array(m.analyser.fftSize);
        m.analyser.getByteTimeDomainData(data);
      }
      bars.current.forEach((bar, i) => {
        if (!bar) return;
        const h = on && data ? 0.18 + Math.min((Math.abs(data[Math.floor((i / BARS) * data.length)] - 128) / 128) * 3, 0.82) : 0.22 + 0.12 * Math.sin(ms / 650 + i * 0.7);
        bar.style.transform = `scaleY(${h.toFixed(3)})`;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [on]);

  useEffect(() => () => music.current?.dispose(), []);

  return (
    <button
      type="button"
      onClick={() => setSound(!on)}
      aria-pressed={on}
      aria-label={on ? "Mute music" : "Play music"}
      className="pointer-events-auto absolute right-5 top-5 z-3 flex items-center gap-3 rounded-full border border-[#B58BFF]/25 bg-[#08051A]/40 px-4 py-2.5 font-sans text-[10px] uppercase tracking-[0.3em] text-[#E4D5FF]/85 backdrop-blur-md transition-colors hover:border-[#B58BFF]/60 hover:text-white md:right-8 md:top-7"
    >
      <span className="flex h-4 items-center gap-[2px]" aria-hidden>
        {Array.from({ length: BARS }, (_, i) => (
          <span
            key={i}
            ref={(el) => {
              bars.current[i] = el;
            }}
            className={`h-full w-[2px] origin-center rounded-full ${on ? "bg-[#B58BFF]" : "bg-[#E4D5FF]/60"}`}
            style={{ transform: "scaleY(0.22)" }}
          />
        ))}
      </span>
      Sound {on ? "on" : "off"}
    </button>
  );
}
