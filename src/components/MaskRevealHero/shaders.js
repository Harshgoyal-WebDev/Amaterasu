// Full-screen quad: skip the camera entirely, the plane is already in clip space.
export const quadVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/**
 * Composite.
 *  - top image everywhere
 *  - "under" image wherever the cursor fluid moves fast enough (hard edge, no shadow)
 *  - on click, a liquid spill of the under image grows from the click point until it
 *    covers the screen; then the two images swap roles (uSwap) so the next click
 *    spills the other one back.
 */
export const compositeFragment = /* glsl */ `
  precision highp float;
  varying vec2 vUv;

  uniform sampler2D uBase;
  uniform sampler2D uReveal;
  uniform sampler2D uVelocity;
  uniform vec2  uRes;
  uniform vec2  uBaseSize;
  uniform vec2  uRevealSize;
  uniform vec2  uParallax;     // smoothed pointer, -1..1
  uniform float uThreshold;
  uniform float uIntro;        // 0 -> 1 fade/zoom-in on load
  uniform float uTime;
  uniform float uSwap;         // 0: base on top, 1: reveal on top
  uniform vec2  uSpillCenter;  // uv
  uniform float uSpillProgress;// 0..1 (0 = no spill)
  uniform float uSpillSeed;
  uniform vec2  uFocus;        // x position of each image's split line (0..1): base, reveal
  uniform sampler2D uTextA;    // heading that belongs to the base image
  uniform sampler2D uTextB;    // heading that belongs to the reveal image
  uniform float uZoom;         // shared zoom from imageLayout() (JS)
  uniform float uSplitX;       // where both split lines sit on screen (0..1)
  uniform float uSharpen;
  uniform sampler2D uDepthA;   // depth for the base image (white = near)
  uniform sampler2D uDepthB;   // depth for the reveal image

  // Max on-screen shift of the nearest/farthest points at full mouse offset.
  const float PARALLAX = 0.0104; // keep in sync with PARALLAX in RevealPlane.jsx
  const float SHADOW_LENGTH = 0.006;  // how far the inner shadow reaches (frame heights)
  const float SHADOW_STRENGTH = 0.2;  // max darkening inside the cut

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }

  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
    return v;
  }

  // Fraction of the image visible at zoom 1 when it covers the screen.
  vec2 coverScale(vec2 res, vec2 img) {
    float rs = res.x / res.y;
    float ri = img.x / img.y;
    return rs < ri ? vec2(rs / ri, 1.0) : vec2(1.0, ri / rs);
  }

  // Cover the screen, with the image's split line (focusX) pinned to screen x = uSplitX.
  // When the frame is wider than the image (landscape phones) the crop is vertical:
  // centre it a little above the middle so the eyes stay in frame, but never past
  // the image edge (with parallax room). On 16:9 and taller frames this is a no-op.
  const float FOCUS_Y = 0.6;
  vec2 coverUv(vec2 uv, vec2 s, float zoom, float focusX) {
    float halfH = s.y / zoom * 0.5;
    float m = PARALLAX * 1.2;
    float cy = clamp(FOCUS_Y, min(0.5, halfH + m), max(0.5, 1.0 - halfH - m));
    return vec2((uv.x - uSplitX) * s.x / zoom + focusX, (uv.y - 0.5) * s.y / zoom + cy);
  }

  // Catmull-Rom bicubic in 9 bilinear taps: much crisper than plain bilinear when
  // the 1920px sources are stretched across a retina / 4K canvas.
  vec3 sampleBicubic(sampler2D tex, vec2 uv, vec2 texSize) {
    vec2 p = uv * texSize;
    vec2 t1 = floor(p - 0.5) + 0.5;
    vec2 f = p - t1;
    vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
    vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
    vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
    vec2 w3 = f * f * (-0.5 + 0.5 * f);
    vec2 w12 = w1 + w2;
    vec2 t0 = (t1 - 1.0) / texSize;
    vec2 t3 = (t1 + 2.0) / texSize;
    vec2 t12 = (t1 + w2 / w12) / texSize;
    vec3 r = vec3(0.0);
    r += texture2D(tex, vec2(t0.x,  t0.y)).rgb  * w0.x  * w0.y;
    r += texture2D(tex, vec2(t12.x, t0.y)).rgb  * w12.x * w0.y;
    r += texture2D(tex, vec2(t3.x,  t0.y)).rgb  * w3.x  * w0.y;
    r += texture2D(tex, vec2(t0.x,  t12.y)).rgb * w0.x  * w12.y;
    r += texture2D(tex, vec2(t12.x, t12.y)).rgb * w12.x * w12.y;
    r += texture2D(tex, vec2(t3.x,  t12.y)).rgb * w3.x  * w12.y;
    r += texture2D(tex, vec2(t0.x,  t3.y)).rgb  * w0.x  * w3.y;
    r += texture2D(tex, vec2(t12.x, t3.y)).rgb  * w12.x * w3.y;
    r += texture2D(tex, vec2(t3.x,  t3.y)).rgb  * w3.x  * w3.y;
    return r;
  }

  // 2.5D: shift each pixel by its depth. Near (white) follows the mouse, far
  // (black) goes against it, mid-depth stays put. Solved by fixed-point
  // iteration so the depth used is the depth of the pixel actually shown.
  vec2 depthUv(sampler2D depth, vec2 base, vec2 dir) {
    vec2 p = base;
    for (int i = 0; i < 6; i++) {
      float d = texture2D(depth, p).r;
      p = base - dir * (d - 0.5) * 2.0;
    }
    return p;
  }

  // Where the depth jumps (face edge against background) the shift stretches the
  // picture. Fill those spots with soft Gaussian splats instead of a smear:
  // a few gaussian-weighted taps at hashed offsets, radius growing with the stretch.
  vec3 splatSample(sampler2D tex, vec2 p, vec2 texSize, float amount) {
    vec2 px = 1.0 / texSize;
    vec2 cell = floor(gl_FragCoord.xy / 3.0);
    vec3 sum = vec3(0.0);
    float wsum = 0.0;
    for (int i = 0; i < 6; i++) {
      float fi = float(i);
      vec2 j = vec2(hash(cell + fi * 1.7), hash(cell.yx + fi * 3.1)) * 2.0 - 1.0;
      float w = exp(-dot(j, j) * 1.5);
      sum += texture2D(tex, p + j * px * (2.0 + amount * 7.0)).rgb * w;
      wsum += w;
    }
    return sum / wsum;
  }

  // Bicubic + a light unsharp mask at source-pixel scale.
  vec3 sampleImage(sampler2D tex, vec2 uv, vec2 texSize) {
    vec3 c = sampleBicubic(tex, uv, texSize);
    vec2 px = 1.0 / texSize;
    vec3 blur = (texture2D(tex, uv + vec2(px.x, 0.0)).rgb + texture2D(tex, uv - vec2(px.x, 0.0)).rgb +
                 texture2D(tex, uv + vec2(0.0, px.y)).rgb + texture2D(tex, uv - vec2(0.0, px.y)).rgb) * 0.25;
    return clamp(c + (c - blur) * uSharpen, 0.0, 1.0);
  }

  // Cursor fluid -> scalar field. Same mapping as drawing the velocity as a colour
  // (white where still) and keying on its inverted red channel, so the shape
  // leans with the motion.
  float cursorField(vec2 p) {
    vec2 v = texture2D(uVelocity, p).xy;
    return clamp(length(v) * 0.5 * (1.0 - v.x), 0.0, 1.0);
  }

  // Signed distance to the spill rim (negative inside), in frame-height units.
  float spillSigned(vec2 p, vec2 asp) {
    vec2 d = (p - uSpillCenter) * asp;
    float dist = length(d);
    vec2 c = uSpillCenter;
    float maxR = max(max(length(c * asp), length((c - vec2(1.0, 0.0)) * asp)),
                     max(length((c - vec2(0.0, 1.0)) * asp), length((c - 1.0) * asp)));
    float R = uSpillProgress * maxR / 0.5; // at progress 1, even the deepest dent clears the far corner

    // Lobes around the rim (angular noise) + fine ripples, both drifting.
    vec2 dir = d / max(dist, 1e-4);
    float lobes = fbm(dir * 1.8 + uSpillSeed + uTime * 0.35);
    float ripple = fbm(p * asp * 7.0 + uSpillSeed - uTime * 0.6);
    float wobble = (lobes - 0.5) * 0.7 + (ripple - 0.5) * 0.18;
    float push = length(texture2D(uVelocity, p).xy) * 0.04; // the fluid pushes the rim too
    return dist - (R * (1.0 + wobble) + push);
  }

  void main() {
    vec2 uv = vUv;
    vec2 asp = vec2(uRes.x / uRes.y, 1.0);

    // --- cursor fluid mask (hard edge) ------------------------------------------
    float field = cursorField(uv);
    float aa = fwidth(field) * 0.75;
    float mask = smoothstep(uThreshold - aa, uThreshold + aa, field);

    // --- click spill (hard edge) -------------------------------------------------
    float spill = 0.0;
    float spillSd = 1.0;
    if (uSpillProgress > 0.0) {
      spillSd = spillSigned(uv, asp);
      float eaa = fwidth(spillSd) * 0.75;
      spill = 1.0 - smoothstep(-eaa, eaa, spillSd);
    }

    // --- inner shadow ---------------------------------------------------------------
    // Treat every reveal as a cut through the layer above it: cursor holes and the
    // spill are one level down, a cursor hole inside a spill is two. A pixel is in
    // shadow when the point toward the light (top-left) sits on a higher level,
    // so the cut's upper-left rim casts a soft shadow into the revealed image.
    vec2 toLight = vec2(-0.55 / asp.x, 0.85) * SHADOW_LENGTH;
    vec2 q = uv + toLight;
    float maskSoftQ = smoothstep(uThreshold * 0.7, uThreshold * 1.4, cursorField(q));
    float spillSoftQ = uSpillProgress > 0.0 ? 1.0 - smoothstep(-0.012, 0.004, spillSigned(q, asp)) : 0.0;
    float levelHere = mask + spill;
    float levelLight = maskSoftQ + spillSoftQ;
    float castShadow = clamp(levelHere - levelLight, 0.0, 1.0);
    // Plus a light ambient darkening hugging the whole inner rim.
    float maskSoft = smoothstep(uThreshold, uThreshold * 1.5, field);
    float spillSoft = uSpillProgress > 0.0 ? 1.0 - smoothstep(-0.01, 0.0, spillSd) : 0.0;
    float rim = clamp(levelHere - (maskSoft + spillSoft), 0.0, 1.0);
    float shadow = clamp(castShadow + rim * 0.45, 0.0, 1.0) * SHADOW_STRENGTH;

    // --- images ---------------------------------------------------------------
    // Both images share one zoom so they keep the same scale, and both split
    // lines land on the same screen x. JS picks that x so the zoom is as small
    // as possible (nothing gets cropped more than it has to).
    vec2 sa = coverScale(uRes, uBaseSize);
    vec2 sb = coverScale(uRes, uRevealSize);
    float zoom = uZoom * mix(1.12, 1.0, uIntro);
    vec2 baseA = coverUv(uv, sa, zoom, uFocus.x);
    vec2 baseB = coverUv(uv, sb, zoom, uFocus.y);
    // Screen-space shift -> each image's uv space, so both layers move alike.
    vec2 pa = depthUv(uDepthA, baseA, uParallax * PARALLAX * sa / zoom);
    vec2 pb = depthUv(uDepthB, baseB, uParallax * PARALLAX * sb / zoom);

    vec3 a = sampleImage(uBase, pa, uBaseSize);
    vec3 b = sampleImage(uReveal, pb, uRevealSize);

    // Stretch = how fast the depth shift changes from pixel to pixel.
    float stretchA = length(fwidth(pa - baseA)) / max(length(fwidth(baseA)), 1e-6);
    float stretchB = length(fwidth(pb - baseB)) / max(length(fwidth(baseB)), 1e-6);
    float splatA = smoothstep(0.08, 0.45, stretchA);
    float splatB = smoothstep(0.08, 0.45, stretchB);
    if (splatA > 0.001) a = mix(a, splatSample(uBase, pa, uBaseSize, splatA), splatA);
    if (splatB > 0.001) b = mix(b, splatSample(uReveal, pb, uRevealSize, splatB), splatB);

    // Each layer = its image, darkened toward the bottom so the type reads, plus
    // its own heading. Masks below then clip picture and heading together.
    float scrim = 0.7 * pow(1.0 - clamp(uv.y / 0.4, 0.0, 1.0), 1.6);
    a *= 1.0 - scrim;
    b *= 1.0 - scrim;
    vec4 ta = texture2D(uTextA, uv);
    vec4 tb = texture2D(uTextB, uv);
    a = mix(a, ta.rgb, ta.a);
    b = mix(b, tb.rgb, tb.a);

    vec3 top = mix(a, b, uSwap);
    vec3 under = mix(b, a, uSwap);

    // XOR the two masks: inside a spill the cursor reveals the image the spill is
    // covering, so the cursor never goes quiet mid-spill and nothing pops when
    // the layers swap at the end.
    float layer = abs(spill - mask);
    vec3 col = mix(top, under, layer) * (1.0 - shadow) * uIntro;
    gl_FragColor = vec4(col, 1.0);
  }
`;
