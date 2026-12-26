// Builds the ocean's shore field off the main thread, at 1 m over the survey extent:
//   R = metres to nearest land * 2 (0..127.5 m)   G = metres inland to the sea * 2 (hides ponds / inland dips)
//   B = kelp canopy density (dark patches in the aerial photo, relative to the surrounding sea)
//   A = rockiness of the nearest shore (1 = rocks / cliffs, 0 = sand beach)
// Out-of-bounds counts as open sea (water.png's own field treats the image edge as land, which drew false surf
// along the survey border). Also builds a tileable 256x256 foam pattern (R = coarse lace, G = fine bubbles).

const INF = 1e20;

function edt1d(f, n, d, v, z) {
  let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const dq = q - v[k]; d[q] = dq * dq + f[v[k]]; }
}

// exact Euclidean distance (in px) to the nearest pixel where src[i] != 0
function edt(src, w, h) {
  const g = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = src[i] ? 0 : INF;
  const n = Math.max(w, h);
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = g[y * w + x];
    edt1d(f, h, d, v, z);
    for (let y = 0; y < h; y++) g[y * w + x] = d[y];
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    for (let x = 0; x < w; x++) f[x] = g[o + x];
    edt1d(f, w, d, v, z);
    for (let x = 0; x < w; x++) out[o + x] = Math.sqrt(d[x]);
  }
  return out;
}

async function pixels(url, w, h, pixelated) {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob, { resizeWidth: w, resizeHeight: h, resizeQuality: pixelated ? 'pixelated' : 'high', colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const cv = new OffscreenCanvas(w, h);
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = !pixelated;
  ctx.drawImage(bmp, 0, 0);
  return ctx.getImageData(0, 0, w, h).data;
}

// box mean via summed-area table, weighted by mask
function boxMean(val, mask, w, h, r) {
  const W = w + 1;
  const S = new Float64Array(W * (h + 1)), M = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let rs = 0, rm = 0;
    for (let x = 0; x < w; x++) {
      const i = y * w + x; rs += val[i] * mask[i]; rm += mask[i];
      S[(y + 1) * W + x + 1] = S[y * W + x + 1] + rs; M[(y + 1) * W + x + 1] = M[y * W + x + 1] + rm;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const s = S[y1 * W + x1] - S[y0 * W + x1] - S[y1 * W + x0] + S[y0 * W + x0];
      const m = M[y1 * W + x1] - M[y0 * W + x1] - M[y1 * W + x0] + M[y0 * W + x0];
      out[y * w + x] = m > 0 ? s / m : 0;
    }
  }
  return out;
}

function foamPattern(N) {
  // tileable foam: R = sheet coverage (fbm with streaks, punched with round holes of many sizes),
  // G = fine bubbly detail. Thresholding R by the foam intensity gives organic patches, not a cell lattice.
  let seed = 1234567;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const lattice = (n) => { const a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = rnd(); return a; };
  const valueNoise = (lat, n, x, y) => {     // x, y in lattice units, wraps at n
    const xi = Math.floor(x), yi = Math.floor(y); let fx = x - xi, fy = y - yi;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const g = (i, j) => lat[((j % n + n) % n) * n + ((i % n + n) % n)];
    const a = g(xi, yi), b = g(xi + 1, yi), c = g(xi, yi + 1), d = g(xi + 1, yi + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  const octs = [4, 8, 16, 32, 64].map(n => ({ n, lat: lattice(n) }));
  const holes = (cells, rMin, rMax) => {
    const pts = []; for (let i = 0; i < cells * cells; i++) pts.push([rnd(), rnd(), rMin + (rMax - rMin) * Math.pow(rnd(), 2)]);
    return (u, v) => {
      const fx = u * cells, fy = v * cells, cx = Math.floor(fx), cy = Math.floor(fy); let m = 1;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const gx = cx + i, gy = cy + j, p = pts[((gy + cells) % cells) * cells + ((gx + cells) % cells)];
        const d = Math.hypot(gx + p[0] - fx, gy + p[1] - fy) / p[2];
        m = Math.min(m, Math.min(1, Math.max(0, (d - 0.7) / 0.3)));
      }
      return m;
    };
  };
  const h1 = holes(9, 0.25, 0.6), h2 = holes(22, 0.2, 0.5), h3 = holes(48, 0.15, 0.45);
  const px = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N;
    let f = 0, amp = 0.5, tot = 0;
    for (const o of octs) { f += amp * valueNoise(o.lat, o.n, u * o.n, v * o.n); tot += amp; amp *= 0.55; }
    f /= tot;
    const sheet = Math.min(1, Math.max(0, (f - 0.2) / 0.6)) * (0.55 + 0.45 * h1(u, v) * h2(u, v));
    const fine = valueNoise(octs[4].lat, 64, u * 64, v * 64) * 0.5 + 0.5 * h3(u, v);
    const i = (y * N + x) * 4;
    px[i] = Math.min(255, sheet * 255); px[i + 1] = Math.min(255, fine * 255); px[i + 2] = 0; px[i + 3] = 255;
  }
  return px;
}

self.onmessage = async (e) => {
  const { waterUrl, surfaceUrl, colorUrl, w, h } = e.data;
  try {
    const [wat, surf, col] = await Promise.all([
      pixels(waterUrl, w, h, true),
      pixels(surfaceUrl, w, h, true),
      pixels(colorUrl, w >> 1, h >> 1, false),
    ]);
    const n = w * h;
    const land = new Uint8Array(n), sea = new Uint8Array(n), rocky = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const s = wat[i * 4 + 2] > 127;
      sea[i] = s ? 1 : 0; land[i] = s ? 0 : 1;
      const cls = surf[i * 4];
      rocky[i] = !s && cls !== 8 && cls !== 7 ? 1 : 0; // anything but sand beach is hard shore
    }
    const dLand = edt(land, w, h), dSea = edt(sea, w, h), dRock = edt(rocky, w, h);
    // kelp: aerial luminance well below the local sea average (2 m grid)
    const w2 = w >> 1, h2 = h >> 1, n2 = w2 * h2;
    const L = new Float32Array(n2), m2 = new Float32Array(n2);
    for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
      const i = y * w2 + x, j = (y * 2) * w + x * 2;
      L[i] = (0.3 * col[i * 4] + 0.55 * col[i * 4 + 1] + 0.15 * col[i * 4 + 2]) / 255;
      m2[i] = sea[j] && dLand[j] > 5 ? 1 : 0;
    }
    const mean = boxMean(L, m2, w2, h2, 35);
    const kraw = new Float32Array(n2);
    for (let i = 0; i < n2; i++) kraw[i] = m2[i] ? Math.max(0, Math.min(1, (mean[i] * 0.86 - L[i]) / (mean[i] * 0.28 + 1e-4))) : 0;
    const one = new Float32Array(n2).fill(1);
    const kelp = boxMean(kraw, one, w2, h2, 2);
    const out = new Uint8Array(n * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      out[i * 4] = Math.min(255, Math.round(dLand[i] * 2));
      out[i * 4 + 1] = Math.min(255, Math.round(dSea[i] * 2));
      out[i * 4 + 2] = Math.round(kelp[(y >> 1) * w2 + (x >> 1)] * 255 * Math.min(1, dLand[i] / 6));
      const rk = 1 - Math.min(1, Math.max(0, (dRock[i] - dLand[i] - 2) / 6));
      out[i * 4 + 3] = Math.round(rk * 255);
    }
    const foam = foamPattern(512);
    self.postMessage({ field: out, foam }, [out.buffer, foam.buffer]);
  } catch (err) {
    self.postMessage({ error: String(err && err.stack || err) });
  }
};
