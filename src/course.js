// Course data: heightfield (1 m lidar), surface classes (0.5 m), holes. CPU-side sampling used by physics + placement.
import * as THREE from 'three';
import { unzipped } from './files.js';

export const CLASS_NAMES = ['oob', 'rough', 'fairway', 'green', 'tee', 'bunker', 'path', 'water', 'beach', 'rock', 'fringe', 'firstcut', 'hazard', 'trees', 'urban'];
export const C = Object.fromEntries(CLASS_NAMES.map((n, i) => [n, i]));

async function loadImageData(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const cv = document.createElement('canvas');
  cv.width = img.width; cv.height = img.height;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  return { img, data: ctx.getImageData(0, 0, img.width, img.height).data, w: img.width, h: img.height };
}

export class Course {
  constructor(base) { this.base = base; }

  async load(onProgress = () => {}) {
    const b = this.base;
    this.meta = await (await fetch(`${b}/course.json`)).json();
    onProgress(0.1, 'Survey data');
    const hb = await (await unzipped(`${b}/height.bin.gz`)).arrayBuffer();
    this.H = new Float32Array(hb);
    this.hw = this.meta.height.w; this.hh = this.meta.height.h;
    onProgress(0.35, 'Lidar terrain');
    const surf = await loadImageData(`${b}/surface.png`);
    // surface.png is greyscale class ids: take red channel
    this.S = new Uint8Array(surf.w * surf.h);
    for (let i = 0; i < this.S.length; i++) this.S[i] = surf.data[i * 4];
    this.sw = surf.w; this.sh = surf.h;
    onProgress(0.5, 'Turf survey');
    const e = this.meta.extent;
    this.minX = e.minX; this.minZ = e.minZ; this.maxX = e.maxX; this.maxZ = e.maxZ;
    this.holes = this.meta.holes;
    // OSM tee polygons are assigned to holes by proximity; a few belong to a neighbouring hole or are old tees off to
    // the side (hole 4's two longest sat 39-59 m left of the routing line, behind houses and trees). Keep only tees
    // within 25 m of the line of play (the routing line's first leg, extended back).
    for (const h of this.holes) {
      const [l0, l1] = h.line, L = Math.hypot(l1[0] - l0[0], l1[1] - l0[1]) || 1, ux = (l1[0] - l0[0]) / L, uz = (l1[1] - l0[1]) / L;
      const ok = h.tees.filter(t => Math.abs(-(t.pos[0] - l0[0]) * uz + (t.pos[1] - l0[1]) * ux) <= 25);
      if (ok.length) h.tees = ok;
    }
    return this;
  }

  // --- heights (bicubic Catmull-Rom on the 1 m grid; row 0 = north = minZ) ---
  hAt(ix, iz) {
    ix = ix < 0 ? 0 : ix >= this.hw ? this.hw - 1 : ix;
    iz = iz < 0 ? 0 : iz >= this.hh ? this.hh - 1 : iz;
    return this.H[iz * this.hw + ix];
  }
  height(x, z) {
    const fx = x - this.minX - 0.5, fz = z - this.minZ - 0.5;
    const ix = Math.floor(fx), iz = Math.floor(fz);
    const tx = fx - ix, tz = fz - iz;
    const cr = (p0, p1, p2, p3, t) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
    const row = (j) => cr(this.hAt(ix - 1, j), this.hAt(ix, j), this.hAt(ix + 1, j), this.hAt(ix + 2, j), tx);
    return cr(row(iz - 1), row(iz), row(iz + 1), row(iz + 2), tz);
  }
  normal(x, z, out = [0, 1, 0], e = 0.35) {
    const hx = this.height(x + e, z) - this.height(x - e, z);
    const hz = this.height(x, z + e) - this.height(x, z - e);
    const nx = -hx, ny = 2 * e, nz = -hz;
    const l = Math.hypot(nx, ny, nz);
    out[0] = nx / l; out[1] = ny / l; out[2] = nz / l;
    return out;
  }
  surface(x, z) {
    const r = this.meta.maps.res;
    const ix = Math.floor((x - this.minX) / r), iz = Math.floor((z - this.minZ) / r);
    if (ix < 0 || iz < 0 || ix >= this.sw || iz >= this.sh) return C.water;
    return this.S[iz * this.sw + ix];
  }
  surfaceName(x, z) { return CLASS_NAMES[this.surface(x, z)]; }

  // GPU textures
  heightTexture() {
    if (this._ht) return this._ht;
    const t = new THREE.DataTexture(this.H, this.hw, this.hh, THREE.RedFormat, THREE.FloatType);
    t.minFilter = t.magFilter = THREE.NearestFilter;
    t.needsUpdate = true;
    this._ht = t;
    return t;
  }
  // smoothed normal map (RGBA8) at 1 m for shading
  normalTexture() {
    if (this._nt) return this._nt;
    const w = this.hw, h = this.hh, H = this.H;
    const out = new Uint8Array(w * h * 4);
    const at = (x, z) => H[Math.min(h - 1, Math.max(0, z)) * w + Math.min(w - 1, Math.max(0, x))];
    for (let z = 0; z < h; z++) for (let x = 0; x < w; x++) {
      // 3x3 Sobel on 1 m grid
      const dx = (at(x + 1, z - 1) + 2 * at(x + 1, z) + at(x + 1, z + 1) - at(x - 1, z - 1) - 2 * at(x - 1, z) - at(x - 1, z + 1)) / 8;
      const dz = (at(x - 1, z + 1) + 2 * at(x, z + 1) + at(x + 1, z + 1) - at(x - 1, z - 1) - 2 * at(x, z - 1) - at(x + 1, z - 1)) / 8;
      let nx = -dx, ny = 1, nz = -dz; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      const i = (z * w + x) * 4;
      out[i] = (nx * 0.5 + 0.5) * 255; out[i + 1] = (ny * 0.5 + 0.5) * 255; out[i + 2] = (nz * 0.5 + 0.5) * 255; out[i + 3] = 255;
    }
    const t = new THREE.DataTexture(out, w, h, THREE.RGBAFormat);
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
    t.needsUpdate = true;
    this._nt = t;
    return t;
  }

  // world <-> map uv (u east, v south)
  uv(x, z) { return [(x - this.minX) / (this.maxX - this.minX), (z - this.minZ) / (this.maxZ - this.minZ)]; }
}
