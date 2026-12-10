/**
 * Outline tracing: converts a labelled raster region into polygons (outer ring + holes)
 * following pixel edges exactly, then simplifies / smooths them.
 */
import type { PolygonGeom, Ring } from '../schema.js';
import { normalizePolygon, pointInRing, signedArea, simplifyRing, smoothRing, unionGeometry } from '../geometry.js';

/**
 * Trace all boundary loops of the pixels for which `inside(x, y)` is true, within the given
 * bounding box (inclusive). Returns rings in pixel-corner coordinates. Outer rings have positive
 * shoelace area, holes negative.
 */
export function traceMask(
  inside: (x: number, y: number) => boolean,
  bbox: { minX: number; minY: number; maxX: number; maxY: number },
): Ring[] {
  const { minX, minY, maxX, maxY } = bbox;
  const W = maxX - minX + 2; // vertex grid width (pixels + 1)
  const key = (x: number, y: number) => (y - minY) * W + (x - minX);
  const edges = new Map<number, number[]>(); // from-vertex -> list of to-vertex keys
  const add = (x0: number, y0: number, x1: number, y1: number) => {
    const k = key(x0, y0);
    const list = edges.get(k);
    const v = key(x1, y1);
    if (list) list.push(v);
    else edges.set(k, [v]);
  };
  let edgeCount = 0;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (!inside(x, y)) continue;
      if (y === minY || !inside(x, y - 1)) {
        add(x, y, x + 1, y);
        edgeCount++;
      }
      if (x === maxX || !inside(x + 1, y)) {
        add(x + 1, y, x + 1, y + 1);
        edgeCount++;
      }
      if (y === maxY || !inside(x, y + 1)) {
        add(x + 1, y + 1, x, y + 1);
        edgeCount++;
      }
      if (x === minX || !inside(x - 1, y)) {
        add(x, y + 1, x, y);
        edgeCount++;
      }
    }
  }
  const toXY = (k: number) => ({ x: (k % W) + minX, y: Math.floor(k / W) + minY });
  const rings: Ring[] = [];
  let used = 0;
  while (used < edgeCount) {
    // find any remaining edge
    let startFrom = -1;
    for (const [k, list] of edges) {
      if (list.length) {
        startFrom = k;
        break;
      }
    }
    if (startFrom < 0) break;
    const ring: Ring = [];
    let from = startFrom;
    let to = edges.get(from)!.shift()!;
    used++;
    let prevDir = { x: 0, y: 0 };
    const startPoint = toXY(from);
    let guard = 0;
    for (;;) {
      const a = toXY(from);
      const b = toXY(to);
      const dir = { x: Math.sign(b.x - a.x), y: Math.sign(b.y - a.y) };
      if (dir.x !== prevDir.x || dir.y !== prevDir.y) ring.push(a);
      prevDir = dir;
      if (to === startFrom) break;
      const outs = edges.get(to);
      if (!outs || outs.length === 0) break;
      let pick = 0;
      if (outs.length > 1) {
        // at pinch vertices turn "left" (screen) so diagonally touching pixels stay in one loop
        let best = Infinity;
        outs.forEach((o, i) => {
          const c = toXY(o);
          const d = { x: Math.sign(c.x - b.x), y: Math.sign(c.y - b.y) };
          const cross = dir.x * d.y - dir.y * d.x;
          if (cross < best) {
            best = cross;
            pick = i;
          }
        });
      }
      from = to;
      to = outs.splice(pick, 1)[0];
      used++;
      if (++guard > edgeCount + 4) break;
    }
    // remove the duplicate start point if direction did not change at closing
    if (ring.length > 1 && ring[0].x === startPoint.x && ring[0].y === startPoint.y) {
      const first = ring[0];
      const second = ring[1];
      const last = ring[ring.length - 1];
      const d1 = { x: Math.sign(second.x - first.x), y: Math.sign(second.y - first.y) };
      const d0 = { x: Math.sign(first.x - last.x), y: Math.sign(first.y - last.y) };
      if (d0.x === d1.x && d0.y === d1.y) ring.shift();
    }
    if (ring.length >= 3) rings.push(ring);
  }
  return rings;
}

/** Group traced rings into polygons with holes. */
export function ringsToPolygons(rings: Ring[]): PolygonGeom[] {
  const outers = rings.filter((r) => signedArea(r) > 0).map((r) => ({ outer: r, holes: [] as Ring[] }));
  const holes = rings.filter((r) => signedArea(r) < 0);
  for (const h of holes) {
    // the smallest outer that contains a point slightly inside the hole edge
    const probe = { x: (h[0].x + h[1].x) / 2, y: (h[0].y + h[1].y) / 2 };
    let best: (typeof outers)[number] | undefined;
    let bestArea = Infinity;
    for (const o of outers) {
      const a = signedArea(o.outer);
      if (a < bestArea && pointInRing(probe, o.outer)) {
        best = o;
        bestArea = a;
      }
    }
    if (best) best.holes.push(h);
  }
  return outers;
}

export interface OutlineOptions {
  /** Douglas-Peucker tolerance in pixels. */
  simplify: number;
  /** Chaikin iterations. */
  smoothing: number;
  /** Pixel -> map coordinate scale. */
  scaleX: number;
  scaleY: number;
  /** Drop holes smaller than this many square pixels. */
  minHoleArea?: number;
}

/** Turn traced pixel polygons into clean map geometry. */
export function polygonsToMapGeometry(polys: PolygonGeom[], opts: OutlineOptions): PolygonGeom[] {
  const process = (ring: Ring): Ring => {
    let r = simplifyRing(ring, opts.simplify);
    if (opts.smoothing > 0) r = smoothRing(r, opts.smoothing);
    return r.map((p) => ({ x: p.x * opts.scaleX, y: p.y * opts.scaleY }));
  };
  const minHole = opts.minHoleArea ?? 0;
  const mapped = polys.map((p) =>
    normalizePolygon({
      outer: process(p.outer),
      holes: p.holes.filter((h) => Math.abs(signedArea(h)) >= minHole).map(process),
    }),
  );
  // union cleans up any self-touching rings produced by diagonal pinches or simplification
  return unionGeometry(mapped);
}
