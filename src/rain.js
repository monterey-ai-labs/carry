// Rain: streaks in a box that follows the camera, falling at ~7 m/s and blown by the course wind. Shown with the Rain sky.
import * as THREE from 'three';

const N = 9000, BX = 44, BY = 22, BZ = 44;
const VS = `
attribute vec3 seed; attribute float tip;
uniform vec3 uCam; uniform float uT; uniform vec2 uWind;
varying float vA;
void main() {
  vec3 box = vec3(${BX}.0, ${BY}.0, ${BZ}.0);
  float fall = 7.5 + fract(seed.x * 13.7) * 2.0;
  vec3 drift = vec3(uWind.x, -fall, uWind.y);
  vec3 p = seed * box + drift * uT;
  p = mod(p - uCam + box * 0.5, box) - box * 0.5 + uCam;
  p -= normalize(drift) * tip * 0.85;   // the streak's upper end
  float d = length(p - uCam);
  vA = smoothstep(1.0, 3.0, d) * (1.0 - smoothstep(14.0, 22.0, d));
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const FS = `
varying float vA; uniform float uI;
void main() { gl_FragColor = vec4(vec3(0.82, 0.85, 0.9), vA * 0.36 * uI); }`;

export class Rain {
  constructor(scene) {
    const seed = new Float32Array(N * 2 * 3), tip = new Float32Array(N * 2), pos = new Float32Array(N * 2 * 3);
    for (let i = 0; i < N; i++) {
      const x = Math.random(), y = Math.random(), z = Math.random();
      for (let k = 0; k < 2; k++) { seed.set([x, y, z], (i * 2 + k) * 3); tip[i * 2 + k] = k; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 3));
    g.setAttribute('tip', new THREE.BufferAttribute(tip, 1));
    this.mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false,
      uniforms: { uCam: { value: new THREE.Vector3() }, uT: { value: 0 }, uWind: { value: new THREE.Vector2() }, uI: { value: 0 } } });
    this.lines = new THREE.LineSegments(g, this.mat);
    this.lines.frustumCulled = false; this.lines.visible = false; this.lines.renderOrder = 5;
    scene.add(this.lines);
    this.target = 0;
  }
  set(on) { this.target = on ? 1 : 0; }
  update(dt, camera, wind) {
    const u = this.mat.uniforms;
    u.uI.value += (this.target - u.uI.value) * Math.min(1, dt * 1.5);
    this.lines.visible = u.uI.value > 0.01;
    if (!this.lines.visible) return;
    u.uT.value = (u.uT.value + dt) % 600;
    u.uCam.value.copy(camera.position);
    u.uWind.value.set(wind.dir[0] * wind.speed * 0.8, wind.dir[1] * wind.speed * 0.8);
  }
}
