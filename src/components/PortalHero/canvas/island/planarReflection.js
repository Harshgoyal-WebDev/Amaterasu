import * as THREE from "three";

/**
 * A low-res planar reflection through a horizontal plane (adapted from
 * three/examples Reflector, as in the hero's water): renders only `layer`,
 * mirrored, into a half-float target. The water samples it with
 * `textureMatrix · worldPosition`.
 */
export function createPlanarReflection(layer) {
  const target = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: true });
  target.texture.generateMipmaps = false;
  const textureMatrix = new THREE.Matrix4();
  const camera = new THREE.PerspectiveCamera();
  camera.layers.set(layer);
  const texel = new THREE.Vector2(1 / 16, 1 / 16);

  const normal = new THREE.Vector3(0, 1, 0);
  const planePoint = new THREE.Vector3();
  const camPos = new THREE.Vector3();
  const view = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  const aim = new THREE.Vector3();
  const rotation = new THREE.Matrix4();
  const plane = new THREE.Plane();
  const clip = new THREE.Vector4();
  const q = new THREE.Vector4();
  const clearColor = new THREE.Color();

  return {
    texture: target.texture,
    textureMatrix,
    texel,
    /** Render the mirrored view of the plane y = `level` (skipped below it). Returns whether it rendered. */
    render(gl, scene, mainCamera, size, level, scale, hide) {
      const w = Math.max(64, Math.round(size.width * gl.getPixelRatio() * scale));
      const h = Math.max(64, Math.round(size.height * gl.getPixelRatio() * scale));
      if (target.width !== w || target.height !== h) {
        target.setSize(w, h);
        texel.set(1 / w, 1 / h);
      }
      planePoint.set(0, level, 0);
      camPos.setFromMatrixPosition(mainCamera.matrixWorld);
      if (camPos.y <= level + 0.02) return false;
      planePoint.x = camPos.x;
      planePoint.z = camPos.z;

      view.subVectors(planePoint, camPos).reflect(normal).negate().add(planePoint);
      rotation.extractRotation(mainCamera.matrixWorld);
      lookAt.set(0, 0, -1).applyMatrix4(rotation).add(camPos);
      aim.subVectors(planePoint, lookAt).reflect(normal).negate().add(planePoint);
      camera.position.copy(view);
      camera.up.set(0, 1, 0).applyMatrix4(rotation).reflect(normal);
      camera.lookAt(aim);
      camera.far = mainCamera.far;
      camera.updateMatrixWorld();
      camera.projectionMatrix.copy(mainCamera.projectionMatrix);

      textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
      textureMatrix.multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);

      // oblique near plane: nothing below the water is reflected
      plane.setFromNormalAndCoplanarPoint(normal, planePoint).applyMatrix4(camera.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const pm = camera.projectionMatrix.elements;
      q.x = (Math.sign(clip.x) + pm[8]) / pm[0];
      q.y = (Math.sign(clip.y) + pm[9]) / pm[5];
      q.z = -1;
      q.w = (1 + pm[10]) / pm[14];
      clip.multiplyScalar(2 / clip.dot(q));
      pm[2] = clip.x;
      pm[6] = clip.y;
      pm[10] = clip.z + 1 - 0.003;
      pm[14] = clip.w;

      const prevTarget = gl.getRenderTarget();
      const prevShadowAuto = gl.shadowMap.autoUpdate;
      const prevAlpha = gl.getClearAlpha();
      gl.getClearColor(clearColor);
      if (hide) hide.visible = false;
      gl.shadowMap.autoUpdate = false; // reuse this frame's shadow maps
      gl.setRenderTarget(target);
      gl.setClearColor(0x000000, 1);
      gl.clear();
      gl.render(scene, camera);
      gl.setRenderTarget(prevTarget);
      gl.setClearColor(clearColor, prevAlpha);
      gl.shadowMap.autoUpdate = prevShadowAuto;
      if (hide) hide.visible = true;
      return true;
    },
    dispose() {
      target.dispose();
    },
  };
}
