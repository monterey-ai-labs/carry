// Green reading: a grid of small dots over the green that drift downhill (speed = slope), shown while putting.
import * as THREE from 'three';

export class GreenRead {
  constructor(scene, course) {
    this.course = course;
    const N = 48 * 48;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(N * 3); this.grad = new Float32Array(N * 3);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aGrad', new THREE.BufferAttribute(this.grad, 3));
    this.uT = { value: 0 };
    const mat = new THREE.ShaderMaterial({
      uniforms: { uT: this.uT, uOpacity: { value: 0 } },
      transparent: true, depthWrite: false,
      vertexShader: `attribute vec3 aGrad; uniform float uT; varying float vA; varying float vS;
        void main(){
          float s = length(aGrad.xz);
          float ph = fract(uT * 0.45 + fract(sin(dot(position.xz, vec2(12.9898, 78.233))) * 43758.5453));
          vec3 p = position + vec3(aGrad.x, 0.0, aGrad.z) / max(s, 1e-4) * ph * 0.9 * clamp(s * 22.0, 0.0, 1.0);
          p.y += aGrad.y * ph * 0.9 * clamp(s * 22.0, 0.0, 1.0) + 0.012;
          vA = sin(ph * 3.14159); vS = s;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp(38.0 / -mv.z, 1.5, 5.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `uniform float uOpacity; varying float vA; varying float vS;
        void main(){
          vec2 c = gl_PointCoord - 0.5; if (dot(c, c) > 0.25) discard;
          // colour by slope: flat white -> 2% yellow -> 4%+ red
          vec3 col = mix(vec3(1.0), vec3(1.0, 0.85, 0.25), smoothstep(0.005, 0.02, vS));
          col = mix(col, vec3(1.0, 0.35, 0.25), smoothstep(0.025, 0.045, vS));
          gl_FragColor = vec4(col, vA * uOpacity * 0.7);
        }`,
    });
    this.mat = mat;
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false; this.points.renderOrder = 8; this.points.visible = false;
    scene.add(this.points);
    this.N = N;
  }
  build(center, aimDir, radius = 11) {
    // grid aligned with the putt line, 0.5 m spacing, only on green/fringe
    const c = this.course; let k = 0;
    const n = Math.min(48, Math.max(14, Math.round(radius * 2 / 0.85))), step = (radius * 2) / n;
    const side = [-aimDir[1], aimDir[0]];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const u = (i - n / 2) * step, v = (j - n / 2) * step;
      const x = center.x + aimDir[0] * v + side[0] * u, z = center.z + aimDir[1] * v + side[1] * u;
      const surf = c.surfaceName(x, z);
      if (surf !== 'green' && surf !== 'fringe') continue;
      const y = c.height(x, z);
      const e = 0.25;
      const gx = (c.height(x + e, z) - c.height(x - e, z)) / (2 * e), gz = (c.height(x, z + e) - c.height(x, z - e)) / (2 * e);
      // downhill direction and drop over 0.9 m
      const s = Math.hypot(gx, gz);
      this.pos.set([x, y, z], k * 3);
      this.grad.set([-gx, -s * s * 0.9 / Math.max(s, 1e-4), -gz], k * 3);
      k++;
    }
    this.points.geometry.setDrawRange(0, k);
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.aGrad.needsUpdate = true;
  }
  update(dt, show) {
    this.uT.value += dt;
    const o = this.mat.uniforms.uOpacity;
    o.value += ((show ? 1 : 0) - o.value) * (1 - Math.exp(-dt * 4));
    this.points.visible = o.value > 0.02;
  }
}
