import * as THREE from "three";

/**
 * Headings are drawn into canvases and composited in the shader with their
 * image, so the cursor fluid and the click spill clip the text exactly like the
 * picture underneath it.
 */

export const HEADING_INTRO = { delay: 0.3, duration: 1.2, stagger: 0.08 };

const expoOut = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

export function createHeading() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 2;
  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  return { canvas, ctx: canvas.getContext("2d"), texture };
}

/** Font family behind Tailwind's font-sans (next/font Geist), with a fallback. */
export function headingFontFamily() {
  const v = getComputedStyle(document.documentElement).getPropertyValue("--font-geist-sans").trim();
  return v ? `${v}, sans-serif` : "sans-serif";
}

/**
 * Bottom-left, uppercase, black weight — same metrics the DOM heading used:
 * 6vw (11vw under 768px), line-height 0.85, tracking -0.04em, 40px (20px) padding.
 * `time` is seconds since the intro started; each line slides up out of its own
 * clipped line box.
 */
export function drawHeading(h, lines, { width, height, dpr, family, time = Infinity }) {
  const { canvas, ctx, texture } = h;
  const W = Math.max(2, Math.round(width * dpr));
  const H = Math.max(2, Math.round(height * dpr));
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const md = width >= 768;
  const fontSize = (md ? 0.06 : 0.11) * width;
  const pad = md ? 40 : 20;
  const lineHeight = fontSize * 0.85;

  ctx.font = `900 ${fontSize}px ${family}`;
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${-0.04 * fontSize}px`;
  ctx.fillStyle = "#fff";
  ctx.textBaseline = "alphabetic";

  // Place the baseline the way CSS does: content box centred in the line box.
  const m = ctx.measureText("H");
  const ascent = m.fontBoundingBoxAscent ?? fontSize * 0.9;
  const descent = m.fontBoundingBoxDescent ?? fontSize * 0.25;

  const n = lines.length;
  lines.forEach((line, i) => {
    const boxTop = height - pad - (n - i) * lineHeight;
    const baseline = boxTop + (lineHeight - (ascent + descent)) / 2 + ascent;
    const { delay, duration, stagger } = HEADING_INTRO;
    const t = Math.min(1, Math.max(0, (time - delay - i * stagger) / duration));
    const offset = (1 - expoOut(t)) * lineHeight * 1.1;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, boxTop - lineHeight * 0.1, width, lineHeight * 1.15);
    ctx.clip();
    ctx.fillText(line.toUpperCase(), pad, baseline + offset);
    ctx.restore();
  });

  texture.needsUpdate = true;
}

export function introDone(lines, time) {
  const { delay, duration, stagger } = HEADING_INTRO;
  return time >= delay + duration + stagger * (lines.length - 1);
}
