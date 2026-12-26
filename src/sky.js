// Sky: real HDRI (Poly Haven, CC0) as background + image-based lighting; sun light placed at the HDRI's sun.
import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

export const SKIES = {
  'Partly cloudy': { file: 'kloofendal_48d_partly_cloudy_puresky_4k.hdr', ratio: 3.2, sun: 4.2, exposure: 1.0, fog: 0.00009 },
  'Clear': { file: 'kloofendal_43d_clear_puresky_4k.hdr', ratio: 4.5, sun: 4.6, exposure: 0.95, fog: 0.00007 },
  'Late afternoon': { file: 'qwantani_late_afternoon_puresky_4k.hdr', ratio: 3.8, sun: 3.8, exposure: 1.05, fog: 0.00010, tint: [1.0, 0.84, 0.64] },
  'Sunset': { file: 'qwantani_sunset_puresky_4k.hdr', ratio: 2.5, sun: 2.6, exposure: 1.25, fog: 0.00012 },
  'Overcast': { file: 'kloofendal_overcast_puresky_4k.hdr', ratio: 0.15, sun: 0.35, exposure: 1.15, fog: 0.00022 },
  // Monterey's summer marine layer: low stratus deck, soft shadowless light, the far shore gone in the fog
  'Marine layer': { file: 'kloofendal_overcast_puresky_4k.hdr', ratio: 0.06, sun: 0.25, exposure: 1.3, fog: 0.0034, blur: 0.55 },
  // a Pacific storm: dark low cloud, rain haze over the bay, the course wet (slower greens, less run: physics env.wet)
  'Rain': { file: 'kloofendal_overcast_puresky_4k.hdr', ratio: 0.04, sun: 0.16, exposure: 0.8, fog: 0.0027, fogLift: 1.14, blur: 0.6, tint: [0.84, 0.88, 0.95] },
};

export class SkySystem {
  constructor(renderer, scene) {
    this.renderer = renderer; this.scene = scene;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.sunDir = new THREE.Vector3(0.4, 0.7, 0.3).normalize();
    this.sunColor = new THREE.Color(1, 0.97, 0.92);
    this.cache = {};
  }

  async set(name, base, yaw = 0) {
    const cfg = SKIES[name];
    let tex = this.cache[cfg.file];
    if (!tex) {
      tex = await new HDRLoader().loadAsync(`${base}/hdri/${cfg.file}`);
      tex.mapping = THREE.EquirectangularReflectionMapping;
      this.cache[cfg.file] = tex;
    }
    this.hdr = tex;
    this.cfg = cfg;
    const { dir, color, horizon, E } = analyse(tex);
    this.Esky = E;
    // physically sensible sun:sky illuminance ratio, and an exposure that puts a grey card at ~18%
    this.sunI = cfg.ratio * E;
    const elev = Math.max(0.08, dir.y);
    this.exposure = cfg.exposure;
    this.sunDirLocal = dir;
    this.horizon = horizon;
    this.sunColor.copy(color);
    // the HDRI's sun disc clips to white in some skies: a sun 15-20 deg up is visibly warm (late afternoon)
    if (cfg.tint) this.sunColor.multiply(new THREE.Color(...cfg.tint));
    this.setYaw(yaw);
    if (this.envRT) this.envRT.dispose();
    this.envRT = this.pmrem.fromEquirectangular(tex);
    this.scene.environment = this.envRT.texture;
    this.scene.background = tex;
    this.scene.backgroundIntensity = 1.0;
    this.scene.backgroundBlurriness = cfg.blur || 0;
    this.scene.environmentIntensity = 1.0;
    return cfg;
  }

  setYaw(yawRad) {
    // rotate the whole sky so the sun comes from a chosen compass direction
    this.yaw = yawRad;
    this.scene.backgroundRotation = new THREE.Euler(0, yawRad, 0);
    this.scene.environmentRotation = new THREE.Euler(0, yawRad, 0);
    this.sunDir.copy(this.sunDirLocal).applyAxisAngle(new THREE.Vector3(0, 1, 0), yawRad);
  }
}

// Find the sun (brightest region) in an equirect HDR and the average horizon colour.
function analyse(tex) {
  const { data, width: w, height: h } = tex.image;
  const isHalf = data instanceof Uint16Array;
  const f = isHalf ? THREE.DataUtils.fromHalfFloat : (x) => x;
  const ch = data.length / (w * h);
  let best = -1, bi = 0, bj = 0;
  for (let j = 0; j < h / 2; j += 2) for (let i = 0; i < w; i += 2) {
    const k = (j * w + i) * ch;
    const L = f(data[k]) + f(data[k + 1]) + f(data[k + 2]);
    if (L > best) { best = L; bi = i; bj = j; }
  }
  const phi = (bi + 0.5) / w * Math.PI * 2;      // longitude
  const theta = (bj + 0.5) / h * Math.PI;        // from zenith
  // three's equirect mapping: u = atan(dir.z, dir.x) / 2pi + 0.5
  const u = phi / (Math.PI * 2) - 0.5;
  const az = u * Math.PI * 2;
  const dir = new THREE.Vector3(Math.cos(az) * Math.sin(theta), Math.cos(theta), Math.sin(az) * Math.sin(theta)).normalize();
  if (dir.y < 0.05) dir.y = 0.05;
  dir.normalize();
  // sun colour: sample around the peak, normalised
  let r = 0, g = 0, b = 0;
  const k = (bj * w + bi) * ch; r = f(data[k]); g = f(data[k + 1]); b = f(data[k + 2]);
  const m = Math.max(r, g, b) || 1;
  const color = new THREE.Color(r / m, g / m, b / m);
  // horizon average
  let hr = 0, hg = 0, hb = 0, n = 0;
  const j0 = Math.floor(h * 0.48);
  for (let i = 0; i < w; i += 8) { const q = (j0 * w + i) * ch; hr += f(data[q]); hg += f(data[q + 1]); hb += f(data[q + 2]); n++; }
  const horizon = new THREE.Color(hr / n, hg / n, hb / n);
  // cosine-weighted sky irradiance on a horizontal plane (excluding the sun disc region)
  let E = 0;
  for (let j = 0; j < h / 2; j += 2) {
    const th = (j + 0.5) / h * Math.PI; const cosT = Math.cos(th), sinT = Math.sin(th);
    let row = 0;
    for (let i = 0; i < w; i += 4) { const q = (j * w + i) * ch; const L = 0.2126 * f(data[q]) + 0.7152 * f(data[q + 1]) + 0.0722 * f(data[q + 2]); row += Math.min(L, 50); }
    E += row / (w / 4) * cosT * sinT * (Math.PI / (h / 2)) * Math.PI * 2 * 0.5 * 2;
  }
  return { dir, color, horizon, E };
}
