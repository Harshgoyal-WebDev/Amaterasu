import * as THREE from "three";

/**
 * Small "stable fluids" solver (Stam 1999) on a low-res grid:
 *   advect (BFECC) -> add cursor force -> divergence -> pressure (Jacobi) -> subtract gradient
 * The resulting velocity field is what drives the reveal mask: where the
 * fluid moves fast enough, the second image shows through.
 */

export const FLUID_DEFAULTS = {
  resolution: 0.1, // grid size relative to the canvas
  cursorSize: 18, // brush size, in grid cells
  mouseForce: 50,
  dissipation: 0.96, // velocity kept per step: lower = trail dies sooner
  dt: 0.014,
  poissonIterations: 4,
  stepInterval: 1 / 60, // fixed simulation rate
};

// Full-screen quad, inset by one cell so the outer border stays at zero velocity.
const insetVertex = /* glsl */ `
  uniform vec2 boundary;
  varying vec2 vUv;
  void main() {
    vec3 pos = position * 2.0; // PlaneGeometry(1,1) -> clip space -1..1
    vUv = 0.5 + pos.xy * 0.5;
    vec2 n = sign(pos.xy);
    pos.xy = (abs(pos.xy) - boundary) * n;
    gl_Position = vec4(pos, 1.0);
  }
`;

const advectFragment = /* glsl */ `
  precision highp float;
  uniform sampler2D velocity;
  uniform float dt;
  uniform float dissipation;
  uniform vec2 fboSize;
  varying vec2 vUv;

  void main() {
    vec2 ratio = max(fboSize.x, fboSize.y) / fboSize;
    // BFECC: trace back, trace forward, correct half the error, trace back again.
    vec2 back = vUv - texture2D(velocity, vUv).xy * dt * ratio;
    vec2 fwd = back + texture2D(velocity, back).xy * dt * ratio;
    vec2 corrected = vUv - (fwd - vUv) * 0.5;
    vec2 back2 = corrected - texture2D(velocity, corrected).xy * dt * ratio;
    gl_FragColor = vec4(texture2D(velocity, back2).xy * dissipation, 0.0, 1.0);
  }
`;

const forceVertex = /* glsl */ `
  uniform vec2 center;
  uniform vec2 scale;
  uniform vec2 px;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec2 pos = position.xy * scale * 2.0 * px + center;
    gl_Position = vec4(pos, 0.0, 1.0);
  }
`;

const forceFragment = /* glsl */ `
  precision highp float;
  uniform vec2 force;
  varying vec2 vUv;
  void main() {
    float d = 1.0 - min(length((vUv - 0.5) * 2.0), 1.0);
    gl_FragColor = vec4(force * d * d, 0.0, 1.0);
  }
`;

const divergenceFragment = /* glsl */ `
  precision highp float;
  uniform sampler2D velocity;
  uniform vec2 px;
  uniform float dt;
  varying vec2 vUv;
  void main() {
    float x0 = texture2D(velocity, vUv - vec2(px.x, 0.0)).x;
    float x1 = texture2D(velocity, vUv + vec2(px.x, 0.0)).x;
    float y0 = texture2D(velocity, vUv - vec2(0.0, px.y)).y;
    float y1 = texture2D(velocity, vUv + vec2(0.0, px.y)).y;
    gl_FragColor = vec4((x1 - x0 + y1 - y0) * 0.5 / dt);
  }
`;

const poissonFragment = /* glsl */ `
  precision highp float;
  uniform sampler2D pressure;
  uniform sampler2D divergence;
  uniform vec2 px;
  varying vec2 vUv;
  void main() {
    float p0 = texture2D(pressure, vUv + vec2(px.x * 2.0, 0.0)).r;
    float p1 = texture2D(pressure, vUv - vec2(px.x * 2.0, 0.0)).r;
    float p2 = texture2D(pressure, vUv + vec2(0.0, px.y * 2.0)).r;
    float p3 = texture2D(pressure, vUv - vec2(0.0, px.y * 2.0)).r;
    float div = texture2D(divergence, vUv).r;
    gl_FragColor = vec4((p0 + p1 + p2 + p3) * 0.25 - div);
  }
`;

const pressureFragment = /* glsl */ `
  precision highp float;
  uniform sampler2D pressure;
  uniform sampler2D velocity;
  uniform vec2 px;
  uniform float dt;
  varying vec2 vUv;
  void main() {
    float p0 = texture2D(pressure, vUv + vec2(px.x, 0.0)).r;
    float p1 = texture2D(pressure, vUv - vec2(px.x, 0.0)).r;
    float p2 = texture2D(pressure, vUv + vec2(0.0, px.y)).r;
    float p3 = texture2D(pressure, vUv - vec2(0.0, px.y)).r;
    vec2 v = texture2D(velocity, vUv).xy;
    v -= vec2(p0 - p1, p2 - p3) * 0.5 * dt;
    gl_FragColor = vec4(v, 0.0, 1.0);
  }
`;

function pass(fragmentShader, uniforms, vertexShader = insetVertex) {
  const material = new THREE.RawShaderMaterial({
    vertexShader: `precision highp float;
attribute vec3 position;
attribute vec2 uv;
${vertexShader}`,
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
  });
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  return { scene, material, mesh };
}

export class FluidSim {
  constructor(options = {}) {
    this.o = { ...FLUID_DEFAULTS, ...options };
    this.camera = new THREE.Camera();
    this.fboSize = new THREE.Vector2(2, 2);
    this.cellScale = new THREE.Vector2(0.01, 0.01);
    this.accum = 0;
    this.mouse = new THREE.Vector2();
    this.mouseOld = new THREE.Vector2();
    this.mouseDelta = new THREE.Vector2();
    this.hasMouse = false;

    const rt = () =>
      new THREE.WebGLRenderTarget(2, 2, {
        type: THREE.HalfFloatType,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        wrapS: THREE.ClampToEdgeWrapping,
        wrapT: THREE.ClampToEdgeWrapping,
        depthBuffer: false,
        stencilBuffer: false,
      });
    this.fbos = { vel0: rt(), vel1: rt(), div: rt(), p0: rt(), p1: rt() };

    const px = this.cellScale;
    this.advect = pass(advectFragment, {
      boundary: { value: px },
      velocity: { value: null },
      dt: { value: this.o.dt },
      dissipation: { value: this.o.dissipation },
      fboSize: { value: this.fboSize },
    });
    this.force = pass(
      forceFragment,
      {
        px: { value: px },
        force: { value: new THREE.Vector2() },
        center: { value: new THREE.Vector2() },
        scale: { value: new THREE.Vector2(this.o.cursorSize, this.o.cursorSize) },
      },
      forceVertex
    );
    this.force.material.blending = THREE.AdditiveBlending;
    this.force.material.transparent = true;
    this.divergence = pass(divergenceFragment, {
      boundary: { value: px },
      velocity: { value: null },
      px: { value: px },
      dt: { value: this.o.dt },
    });
    this.poisson = pass(poissonFragment, {
      boundary: { value: px },
      pressure: { value: null },
      divergence: { value: null },
      px: { value: px },
    });
    this.pressure = pass(pressureFragment, {
      boundary: { value: px },
      pressure: { value: null },
      velocity: { value: null },
      px: { value: px },
      dt: { value: this.o.dt },
    });
  }

  get texture() {
    return this.fbos.vel0.texture;
  }

  resize(gl, width, height) {
    const w = Math.max(8, Math.round(this.o.resolution * width));
    const h = Math.max(8, Math.round(this.o.resolution * height));
    this.fboSize.set(w, h);
    // Cell size tied to width so the brush keeps its feel across screens.
    const cell = 1 / (1100 * this.o.resolution);
    this.cellScale.set(cell, cell);
    for (const k in this.fbos) this.fbos[k].setSize(w, h);
    const prevTarget = gl.getRenderTarget();
    for (const k in this.fbos) {
      gl.setRenderTarget(this.fbos[k]);
      gl.clear();
    }
    gl.setRenderTarget(prevTarget);
  }

  /**
   * mouse: pointer in clip space (-1..1, y up), or null before the first move.
   * Steps at a fixed rate; force only comes from the pointer actually moving.
   */
  update(gl, delta, mouse) {
    this.accum += Math.min(delta, 0.1);
    if (this.accum < this.o.stepInterval) return;
    this.accum %= this.o.stepInterval;

    if (mouse) {
      this.mouse.copy(mouse);
      if (!this.hasMouse) this.mouseOld.copy(mouse); // no jump on first contact
      this.hasMouse = true;
    }
    this.mouseDelta.subVectors(this.mouse, this.mouseOld);
    this.mouseOld.copy(this.mouse);
    this.step(gl, this.mouse, this.mouseDelta);
  }

  render(gl, p, target, clear = true) {
    gl.setRenderTarget(target);
    if (clear) gl.clear();
    gl.render(p.scene, this.camera);
  }

  step(gl, mouse, mouseDelta) {
    const { fbos, o } = this;
    const prevAutoClear = gl.autoClear;
    const prevTarget = gl.getRenderTarget();
    gl.autoClear = false;

    // 1. advect velocity: vel0 -> vel1
    this.advect.material.uniforms.velocity.value = fbos.vel0.texture;
    this.advect.material.uniforms.dissipation.value = o.dissipation;
    this.render(gl, this.advect, fbos.vel1);

    // 2. splat cursor force on top of vel1 (additive, no clear)
    const fu = this.force.material.uniforms;
    // The brush is square in clip space, i.e. as tall as it is wide only on a
    // square screen. Landscape keeps the reference's slightly wide brush; on
    // portrait (phones, upright tablets) widen it so it stays round, sized by height.
    const aspect = this.fboSize.x / this.fboSize.y;
    const widen = aspect < 1 ? 1 / aspect : 1;
    const sx = o.cursorSize * this.cellScale.x * widen;
    const sy = o.cursorSize * this.cellScale.y;
    fu.force.value.set((mouseDelta.x / 2) * o.mouseForce, (mouseDelta.y / 2) * o.mouseForce);
    fu.center.value.set(
      THREE.MathUtils.clamp(mouse.x, -1 + sx + this.cellScale.x * 2, 1 - sx - this.cellScale.x * 2),
      THREE.MathUtils.clamp(mouse.y, -1 + sy + this.cellScale.y * 2, 1 - sy - this.cellScale.y * 2)
    );
    fu.scale.value.set(o.cursorSize * widen, o.cursorSize);
    this.render(gl, this.force, fbos.vel1, false);

    // 3. divergence of vel1
    this.divergence.material.uniforms.velocity.value = fbos.vel1.texture;
    this.render(gl, this.divergence, fbos.div);

    // 4. pressure solve (Jacobi), warm-started from last frame
    const pu = this.poisson.material.uniforms;
    pu.divergence.value = fbos.div.texture;
    let pIn = fbos.p0;
    let pOut = fbos.p1;
    for (let i = 0; i < o.poissonIterations; i++) {
      pu.pressure.value = pIn.texture;
      this.render(gl, this.poisson, pOut);
      [pIn, pOut] = [pOut, pIn];
    }

    // 5. make it divergence-free: vel1 - grad(p) -> vel0
    this.pressure.material.uniforms.velocity.value = fbos.vel1.texture;
    this.pressure.material.uniforms.pressure.value = pIn.texture;
    this.render(gl, this.pressure, fbos.vel0);

    gl.setRenderTarget(prevTarget);
    gl.autoClear = prevAutoClear;
  }

  dispose() {
    for (const k in this.fbos) this.fbos[k].dispose();
    for (const p of [this.advect, this.force, this.divergence, this.poisson, this.pressure]) {
      p.material.dispose();
      p.mesh.geometry.dispose();
    }
  }
}
