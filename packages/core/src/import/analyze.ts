/**
 * Smart Map Import, step 1: analyse an image.
 *
 * Detects dominant colors (clusters), labels every pixel with a cluster, cleans up anti-aliasing
 * and compression noise, and finds connected regions. Nothing here decides what a color *means*:
 * that is always asked from the developer. Pixels and regions the analysis is unsure about are
 * reported so the editor can ask for confirmation instead of guessing silently.
 */
import type { ImportSettings } from '../schema.js';
import { type Lab, type Rgb, deltaE, labDistanceToSegment, labToRgb, rgbToHex, rgbToLab } from './color.js';

export interface RasterImage {
  width: number;
  height: number;
  /** RGBA, 4 bytes per pixel. */
  data: Uint8ClampedArray | Uint8Array;
}

export interface ColorCluster {
  id: string;
  index: number;
  color: string;
  lab: Lab;
  pixelCount: number;
  share: number;
  regionIds: string[];
}

export interface ImportRegion {
  id: string;
  index: number;
  clusterId: string;
  pixelCount: number;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  centroid: { x: number; y: number };
}

export interface ImportAnalysis {
  /** Analysis raster size (the image is downscaled to the working resolution). */
  width: number;
  height: number;
  sourceWidth: number;
  sourceHeight: number;
  /** Cluster index per pixel after cleanup (every pixel is labelled after cleanup). */
  labels: Int32Array;
  /** Region index per pixel. */
  regionMap: Int32Array;
  clusters: ColorCluster[];
  regions: ImportRegion[];
  /** Pixels that matched no dominant color before cleanup (filled from their neighbours). */
  unmatchedPixels: number;
  /** Colors recognised as blends at the edge between two other colors (anti-aliasing). */
  blendColors: string[];
  settings: ImportSettings;
}

export const DEFAULT_IMPORT_SETTINGS: ImportSettings = {
  tolerance: 14,
  workingResolution: 512,
  minRegionPixels: 24,
  cleanupPasses: 2,
  simplify: 0.9,
  smoothing: 0,
  mapWidth: 120,
  mapHeight: 120,
};

/** Box-filter downscale with alpha compositing over white (paper). */
export function downscale(img: RasterImage, maxSide: number): RasterImage {
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const out = new Uint8ClampedArray(w * h * 4);
  const fx = img.width / w;
  const fy = img.height / h;
  for (let y = 0; y < h; y++) {
    const sy0 = Math.floor(y * fy);
    const sy1 = Math.max(sy0 + 1, Math.floor((y + 1) * fy));
    for (let x = 0; x < w; x++) {
      const sx0 = Math.floor(x * fx);
      const sx1 = Math.max(sx0 + 1, Math.floor((x + 1) * fx));
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let sy = sy0; sy < sy1 && sy < img.height; sy++) {
        for (let sx = sx0; sx < sx1 && sx < img.width; sx++) {
          const i = (sy * img.width + sx) * 4;
          const a = img.data[i + 3] / 255;
          r += img.data[i] * a + 255 * (1 - a);
          g += img.data[i + 1] * a + 255 * (1 - a);
          b += img.data[i + 2] * a + 255 * (1 - a);
          n++;
        }
      }
      const o = (y * w + x) * 4;
      out[o] = r / n;
      out[o + 1] = g / n;
      out[o + 2] = b / n;
      out[o + 3] = 255;
    }
  }
  return { width: w, height: h, data: out };
}

interface Bin {
  key: number;
  count: number;
  lab: Lab;
}

function buildHistogram(img: RasterImage): { bins: Bin[]; pixelBins: Int32Array } {
  const map = new Map<number, { count: number; r: number; g: number; b: number }>();
  const n = img.width * img.height;
  const pixelBins = new Int32Array(n);
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    const r = img.data[i];
    const g = img.data[i + 1];
    const b = img.data[i + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    pixelBins[p] = key;
    const e = map.get(key);
    if (e) {
      e.count++;
      e.r += r;
      e.g += g;
      e.b += b;
    } else map.set(key, { count: 1, r, g, b });
  }
  const bins: Bin[] = [];
  for (const [key, e] of map) {
    bins.push({ key, count: e.count, lab: rgbToLab([e.r / e.count, e.g / e.count, e.b / e.count]) });
  }
  bins.sort((a, b) => b.count - a.count);
  return { bins, pixelBins };
}

interface Center {
  lab: Lab;
  count: number;
}

function clusterBins(bins: Bin[], tolerance: number): { centers: Center[]; assignment: Map<number, number> } {
  let centers: Center[] = [];
  for (const bin of bins) {
    let best = -1;
    let bestD = Infinity;
    for (let c = 0; c < centers.length; c++) {
      const d = deltaE(bin.lab, centers[c].lab);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    if (best >= 0 && bestD <= tolerance) {
      const c = centers[best];
      const t = c.count + bin.count;
      c.lab = [
        (c.lab[0] * c.count + bin.lab[0] * bin.count) / t,
        (c.lab[1] * c.count + bin.lab[1] * bin.count) / t,
        (c.lab[2] * c.count + bin.lab[2] * bin.count) / t,
      ];
      c.count = t;
    } else {
      centers.push({ lab: [...bin.lab] as Lab, count: bin.count });
    }
  }
  // k-means style refinement
  const assignment = new Map<number, number>();
  for (let iter = 0; iter < 4; iter++) {
    const acc = centers.map(() => ({ l: 0, a: 0, b: 0, n: 0 }));
    for (const bin of bins) {
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < centers.length; c++) {
        const d = deltaE(bin.lab, centers[c].lab);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      assignment.set(bin.key, best);
      const a = acc[best];
      a.l += bin.lab[0] * bin.count;
      a.a += bin.lab[1] * bin.count;
      a.b += bin.lab[2] * bin.count;
      a.n += bin.count;
    }
    centers = centers.map((c, i) =>
      acc[i].n > 0 ? { lab: [acc[i].l / acc[i].n, acc[i].a / acc[i].n, acc[i].b / acc[i].n] as Lab, count: acc[i].n } : { ...c, count: 0 },
    );
  }
  // merge centers that ended up closer than the tolerance (similar-color grouping)
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < centers.length; i++) {
      for (let j = i + 1; j < centers.length; j++) {
        if (centers[i].count > 0 && centers[j].count > 0 && deltaE(centers[i].lab, centers[j].lab) <= tolerance * 0.85) {
          const a = centers[i];
          const b = centers[j];
          const t = a.count + b.count;
          centers[i] = {
            lab: [(a.lab[0] * a.count + b.lab[0] * b.count) / t, (a.lab[1] * a.count + b.lab[1] * b.count) / t, (a.lab[2] * a.count + b.lab[2] * b.count) / t],
            count: t,
          };
          centers[j] = { ...b, count: 0 };
          for (const [k, v] of assignment) if (v === j) assignment.set(k, i);
          merged = true;
          break outer;
        }
      }
    }
  }
  return { centers, assignment };
}

/**
 * Analyse an image. `img` may be any size; it is downscaled to `settings.workingResolution`.
 */
export function analyzeImage(source: RasterImage, partial: Partial<ImportSettings> = {}): ImportAnalysis {
  const settings: ImportSettings = { ...DEFAULT_IMPORT_SETTINGS, ...partial };
  const img = downscale(source, settings.workingResolution);
  const { width: w, height: h } = img;
  const n = w * h;
  const { bins, pixelBins } = buildHistogram(img);
  const { centers, assignment } = clusterBins(bins, settings.tolerance);

  // Identify anti-aliasing blends: small clusters lying "between" two larger clusters.
  const order = centers.map((c, i) => i).filter((i) => centers[i].count > 0).sort((a, b) => centers[b].count - centers[a].count);
  const isBlend = new Set<number>();
  for (const c of order) {
    const cc = centers[c];
    for (let ai = 0; ai < order.length && !isBlend.has(c); ai++) {
      for (let bi = ai + 1; bi < order.length; bi++) {
        const a = order[ai];
        const b = order[bi];
        if (a === c || b === c) continue;
        const ca = centers[a];
        const cb = centers[b];
        if (cc.count > 0.2 * Math.min(ca.count, cb.count)) continue;
        if (deltaE(ca.lab, cb.lab) < settings.tolerance * 2) continue;
        if (labDistanceToSegment(cc.lab, ca.lab, cb.lab) < settings.tolerance * 0.6) {
          isBlend.add(c);
          break;
        }
      }
    }
  }

  // Map cluster indices to compact list of kept clusters.
  const kept = order.filter((i) => !isBlend.has(i));
  const keptIndex = new Map<number, number>();
  kept.forEach((ci, k) => keptIndex.set(ci, k));

  // Label pixels.
  const labels = new Int32Array(n);
  let unmatched = 0;
  const binLab = new Map<number, Lab>();
  for (const b of bins) binLab.set(b.key, b.lab);
  const binLabel = new Map<number, number>();
  for (const b of bins) {
    const ci = assignment.get(b.key) ?? -1;
    let label = -1;
    if (ci >= 0 && keptIndex.has(ci) && deltaE(b.lab, centers[ci].lab) <= settings.tolerance * 1.5) label = keptIndex.get(ci)!;
    else if (!isBlend.has(ci)) {
      // closest kept cluster if reasonably close
      let best = -1;
      let bestD = Infinity;
      for (const k of kept) {
        const d = deltaE(b.lab, centers[k].lab);
        if (d < bestD) {
          bestD = d;
          best = k;
        }
      }
      if (best >= 0 && bestD <= settings.tolerance * 1.5) label = keptIndex.get(best)!;
    }
    binLabel.set(b.key, label);
  }
  for (let p = 0; p < n; p++) {
    const l = binLabel.get(pixelBins[p]) ?? -1;
    labels[p] = l;
    if (l < 0) unmatched++;
  }

  // Cleanup: fill unmatched pixels from neighbours and remove isolated speckles.
  majorityFilter(labels, w, h, settings.cleanupPasses, kept.length);

  // Connected components (8-connectivity).
  let { regionMap, regions } = findRegions(labels, w, h);

  // Speck cleanup: regions of only a few pixels (anti-aliasing / compression leftovers) are merged
  // into the label that surrounds them. Colors that disappear entirely are reported as blends so the
  // developer can review them.
  const speck = settings.cleanupPasses > 0 ? 3 : 0;
  if (speck > 0 && regions.some((r) => r.count <= speck)) {
    for (let iter = 0; iter < 3; iter++) {
      let changed = false;
      for (let ri = 0; ri < regions.length; ri++) {
        const r = regions[ri];
        if (r.count > speck) continue;
        const counts = new Map<number, number>();
        for (let y = Math.max(0, r.minY - 1); y <= Math.min(h - 1, r.maxY + 1); y++) {
          for (let x = Math.max(0, r.minX - 1); x <= Math.min(w - 1, r.maxX + 1); x++) {
            const p = y * w + x;
            if (regionMap[p] === ri) continue;
            counts.set(labels[p], (counts.get(labels[p]) ?? 0) + 1);
          }
        }
        let best = -1;
        let bestC = 0;
        for (const [l, c] of counts) if (l >= 0 && l !== r.label && c > bestC) {
          best = l;
          bestC = c;
        }
        if (best < 0) continue;
        for (let y = r.minY; y <= r.maxY; y++) for (let x = r.minX; x <= r.maxX; x++) if (regionMap[y * w + x] === ri) labels[y * w + x] = best;
        changed = true;
      }
      ({ regionMap, regions } = findRegions(labels, w, h));
      if (!changed) break;
    }
  }

  const clusterPixelCounts = new Array(kept.length).fill(0);
  for (let p = 0; p < n; p++) if (labels[p] >= 0) clusterPixelCounts[labels[p]]++;

  const clusters: ColorCluster[] = kept.map((ci, k) => ({
    id: `clr_${k}`,
    index: k,
    color: rgbToHex(labToRgb(centers[ci].lab) as Rgb),
    lab: centers[ci].lab,
    pixelCount: clusterPixelCounts[k],
    share: clusterPixelCounts[k] / n,
    regionIds: [],
  }));
  const regionList: ImportRegion[] = regions.map((r, i) => ({
    id: `rgn_${i}`,
    index: i,
    clusterId: clusters[r.label]?.id ?? 'clr_unknown',
    pixelCount: r.count,
    bbox: { minX: r.minX, minY: r.minY, maxX: r.maxX, maxY: r.maxY },
    centroid: { x: r.sx / r.count + 0.5, y: r.sy / r.count + 0.5 },
  }));
  for (const r of regionList) clusters.find((c) => c.id === r.clusterId)?.regionIds.push(r.id);

  return {
    width: w,
    height: h,
    sourceWidth: source.width,
    sourceHeight: source.height,
    labels,
    regionMap,
    clusters: clusters.filter((c) => c.pixelCount > 0),
    regions: regionList,
    unmatchedPixels: unmatched,
    blendColors: [
      ...[...isBlend].map((ci) => rgbToHex(labToRgb(centers[ci].lab) as Rgb)),
      ...clusters.filter((c) => c.pixelCount === 0).map((c) => c.color),
    ],
    settings,
  };
}

function majorityFilter(labels: Int32Array, w: number, h: number, passes: number, labelCount: number): void {
  const counts = new Int32Array(Math.max(1, labelCount));
  // First fill unmatched pixels iteratively (always, so every pixel ends up labelled).
  let remaining = true;
  let guard = 0;
  while (remaining && guard++ < 64) {
    remaining = false;
    const next = labels.slice();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        if (labels[p] >= 0) continue;
        counts.fill(0);
        let best = -1;
        let bestC = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
            const l = labels[yy * w + xx];
            if (l < 0) continue;
            const c = ++counts[l];
            if (c > bestC) {
              bestC = c;
              best = l;
            }
          }
        }
        if (best >= 0) next[p] = best;
        else remaining = true;
      }
    }
    labels.set(next);
  }
  // Speckle removal passes.
  for (let pass = 0; pass < passes; pass++) {
    const next = labels.slice();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        const own = labels[p];
        counts.fill(0);
        let best = -1;
        let bestC = 0;
        let ownC = 0;
        let total = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
            const l = labels[yy * w + xx];
            total++;
            if (l < 0) continue;
            if (l === own) ownC++;
            const c = ++counts[l];
            if (c > bestC) {
              bestC = c;
              best = l;
            }
          }
        }
        // Only flip pixels that are almost completely surrounded by another label.
        if (best >= 0 && best !== own && ownC <= 1 && bestC >= total - 2) next[p] = best;
      }
    }
    labels.set(next);
  }
}

interface RawRegion {
  label: number;
  count: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  sx: number;
  sy: number;
}

export function findRegions(labels: Int32Array, w: number, h: number): { regionMap: Int32Array; regions: RawRegion[] } {
  const regionMap = new Int32Array(w * h).fill(-1);
  const regions: RawRegion[] = [];
  const stack = new Int32Array(w * h);
  for (let start = 0; start < w * h; start++) {
    if (regionMap[start] >= 0 || labels[start] < 0) continue;
    const label = labels[start];
    const id = regions.length;
    const r: RawRegion = { label, count: 0, minX: w, minY: h, maxX: 0, maxY: 0, sx: 0, sy: 0 };
    let sp = 0;
    stack[sp++] = start;
    regionMap[start] = id;
    while (sp > 0) {
      const p = stack[--sp];
      const x = p % w;
      const y = (p - x) / w;
      r.count++;
      r.sx += x;
      r.sy += y;
      if (x < r.minX) r.minX = x;
      if (y < r.minY) r.minY = y;
      if (x > r.maxX) r.maxX = x;
      if (y > r.maxY) r.maxY = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const q = yy * w + xx;
          if (regionMap[q] < 0 && labels[q] === label) {
            regionMap[q] = id;
            stack[sp++] = q;
          }
        }
      }
    }
    regions.push(r);
  }
  return { regionMap, regions };
}

/** Which cluster is under an analysis pixel (eyedropper). */
export function clusterAt(analysis: ImportAnalysis, x: number, y: number): ColorCluster | undefined {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  if (xi < 0 || yi < 0 || xi >= analysis.width || yi >= analysis.height) return undefined;
  const l = analysis.labels[yi * analysis.width + xi];
  return analysis.clusters.find((c) => c.index === l);
}

/** Which region is under an analysis pixel. */
export function regionAt(analysis: ImportAnalysis, x: number, y: number): ImportRegion | undefined {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  if (xi < 0 || yi < 0 || xi >= analysis.width || yi >= analysis.height) return undefined;
  const r = analysis.regionMap[yi * analysis.width + xi];
  return r >= 0 ? analysis.regions[r] : undefined;
}
