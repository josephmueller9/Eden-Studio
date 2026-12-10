/**
 * Geometry utilities for map data: measurements, simplification, smoothing, polygon booleans
 * (via Clipper, integer arithmetic for robustness), stroke buffering and triangulation (earcut).
 *
 * Orientation convention: outer rings have a positive shoelace area, holes negative.
 * (`area = sum(x_i * y_{i+1} - x_{i+1} * y_i) / 2` computed on the raw x/y values.)
 */
import ClipperLib from 'clipper-lib';
import earcut from 'earcut';
import type { PolygonGeom, Ring, Vec2 } from './schema.js';

export const CLIPPER_SCALE = 1000; // 1 mm precision

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function signedArea(ring: Ring): number {
  let a = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % n];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

export function polygonArea(poly: PolygonGeom): number {
  return Math.abs(signedArea(poly.outer)) - poly.holes.reduce((s, h) => s + Math.abs(signedArea(h)), 0);
}

export function geometryArea(geoms: PolygonGeom[]): number {
  return geoms.reduce((s, g) => s + polygonArea(g), 0);
}

export function orientRing(ring: Ring, positive: boolean): Ring {
  const a = signedArea(ring);
  if ((a >= 0) === positive) return ring;
  return [...ring].reverse();
}

export function normalizePolygon(poly: PolygonGeom): PolygonGeom {
  return { outer: orientRing(poly.outer, true), holes: poly.holes.map((h) => orientRing(h, false)) };
}

export function pointInRing(p: Vec2, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function pointInPolygon(p: Vec2, poly: PolygonGeom): boolean {
  if (!pointInRing(p, poly.outer)) return false;
  return !poly.holes.some((h) => pointInRing(p, h));
}

export function pointInGeometry(p: Vec2, geoms: PolygonGeom[]): boolean {
  return geoms.some((g) => pointInPolygon(p, g));
}

export function ringBounds(ring: Ring, b?: Bounds): Bounds {
  const out = b ?? { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const p of ring) {
    if (p.x < out.minX) out.minX = p.x;
    if (p.y < out.minY) out.minY = p.y;
    if (p.x > out.maxX) out.maxX = p.x;
    if (p.y > out.maxY) out.maxY = p.y;
  }
  return out;
}

export function geometryBounds(geoms: PolygonGeom[]): Bounds {
  const b: Bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const g of geoms) ringBounds(g.outer, b);
  return b;
}

export function pointsBounds(points: Vec2[]): Bounds {
  return ringBounds(points);
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function distanceToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return distance(p, a);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function distanceToRing(p: Vec2, ring: Ring): number {
  let d = Infinity;
  for (let i = 0; i < ring.length; i++) d = Math.min(d, distanceToSegment(p, ring[i], ring[(i + 1) % ring.length]));
  return d;
}

export function polylineLength(points: Vec2[]): number {
  let l = 0;
  for (let i = 1; i < points.length; i++) l += distance(points[i - 1], points[i]);
  return l;
}

export function centroid(ring: Ring): Vec2 {
  const a = signedArea(ring);
  if (Math.abs(a) < 1e-9) {
    const s = ring.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 });
    return { x: s.x / ring.length, y: s.y / ring.length };
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % ring.length];
    const f = p.x * q.y - q.x * p.y;
    cx += (p.x + q.x) * f;
    cy += (p.y + q.y) * f;
  }
  return { x: cx / (6 * a), y: cy / (6 * a) };
}

function dpOpen(points: Vec2[], epsilon: number): Vec2[] {
  if (points.length <= 2) return points;
  let maxD = 0;
  let idx = 0;
  const a = points[0];
  const b = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i++) {
    const d = distanceToSegment(points[i], a, b);
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD > epsilon) {
    const left = dpOpen(points.slice(0, idx + 1), epsilon);
    const right = dpOpen(points.slice(idx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [a, b];
}

/** Douglas-Peucker simplification of an open polyline. */
export function simplifyPolyline(points: Vec2[], epsilon: number): Vec2[] {
  if (epsilon <= 0) return points;
  return dpOpen(points, epsilon);
}

/** Douglas-Peucker simplification of a closed ring. Keeps at least 3 points. */
export function simplifyRing(ring: Ring, epsilon: number): Ring {
  if (ring.length <= 3 || epsilon <= 0) return ring;
  // split the ring at the point farthest from the first point to keep shape stable
  let far = 0;
  let farD = -1;
  for (let i = 1; i < ring.length; i++) {
    const d = distance(ring[0], ring[i]);
    if (d > farD) {
      farD = d;
      far = i;
    }
  }
  const a = dpOpen(ring.slice(0, far + 1), epsilon);
  const b = dpOpen([...ring.slice(far), ring[0]], epsilon);
  const out = [...a.slice(0, -1), ...b.slice(0, -1)];
  return out.length >= 3 ? out : ring;
}

/** Chaikin corner cutting for closed rings. */
export function smoothRing(ring: Ring, iterations: number): Ring {
  let r = ring;
  for (let it = 0; it < iterations; it++) {
    const out: Ring = [];
    for (let i = 0; i < r.length; i++) {
      const p = r[i];
      const q = r[(i + 1) % r.length];
      out.push({ x: 0.75 * p.x + 0.25 * q.x, y: 0.75 * p.y + 0.25 * q.y });
      out.push({ x: 0.25 * p.x + 0.75 * q.x, y: 0.25 * p.y + 0.75 * q.y });
    }
    r = out;
  }
  return r;
}

export function mapPolygon(poly: PolygonGeom, fn: (p: Vec2) => Vec2): PolygonGeom {
  return { outer: poly.outer.map(fn), holes: poly.holes.map((h) => h.map(fn)) };
}

export function mapGeometry(geoms: PolygonGeom[], fn: (p: Vec2) => Vec2): PolygonGeom[] {
  return geoms.map((g) => mapPolygon(g, fn));
}

export function translateGeometry(geoms: PolygonGeom[], dx: number, dy: number): PolygonGeom[] {
  return mapGeometry(geoms, (p) => ({ x: p.x + dx, y: p.y + dy }));
}

export function rotatePoint(p: Vec2, center: Vec2, degrees: number): Vec2 {
  const r = (degrees * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  return { x: center.x + dx * c - dy * s, y: center.y + dx * s + dy * c };
}

export function rectPolygon(x: number, y: number, w: number, h: number): PolygonGeom {
  const x0 = Math.min(x, x + w);
  const y0 = Math.min(y, y + h);
  const x1 = Math.max(x, x + w);
  const y1 = Math.max(y, y + h);
  return normalizePolygon({
    outer: [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
    holes: [],
  });
}

export function ellipsePolygon(cx: number, cy: number, rx: number, ry: number, segments = 40): PolygonGeom {
  const outer: Ring = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    outer.push({ x: cx + Math.cos(a) * Math.abs(rx), y: cy + Math.sin(a) * Math.abs(ry) });
  }
  return normalizePolygon({ outer, holes: [] });
}

// ---------------------------------------------------------------------------------------------
// Clipper based booleans
// ---------------------------------------------------------------------------------------------

type IntPoint = { X: number; Y: number };
type IntPath = IntPoint[];

function toPath(ring: Ring): IntPath {
  return ring.map((p) => ({ X: Math.round(p.x * CLIPPER_SCALE), Y: Math.round(p.y * CLIPPER_SCALE) }));
}

function toPaths(geoms: PolygonGeom[]): IntPath[] {
  const out: IntPath[] = [];
  for (const g of geoms) {
    const outer = toPath(g.outer);
    if (outer.length < 3) continue;
    if (!ClipperLib.Clipper.Orientation(outer)) outer.reverse();
    out.push(outer);
    for (const h of g.holes) {
      const hp = toPath(h);
      if (hp.length < 3) continue;
      if (ClipperLib.Clipper.Orientation(hp)) hp.reverse();
      out.push(hp);
    }
  }
  return out;
}

function fromPath(path: IntPath): Ring {
  return path.map((p) => ({ x: p.X / CLIPPER_SCALE, y: p.Y / CLIPPER_SCALE }));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function fromPolyTree(tree: any): PolygonGeom[] {
  const result: PolygonGeom[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const visitOuter = (node: any) => {
    const outer = orientRing(fromPath(node.Contour()), true);
    const holes: Ring[] = [];
    for (const child of node.Childs()) {
      holes.push(orientRing(fromPath(child.Contour()), false));
      for (const island of child.Childs()) visitOuter(island);
    }
    if (outer.length >= 3) result.push({ outer, holes: holes.filter((h) => h.length >= 3) });
  };
  for (const child of tree.Childs()) visitOuter(child);
  return result;
}

function execute(clipType: number, subject: PolygonGeom[], clip: PolygonGeom[]): PolygonGeom[] {
  const c = new ClipperLib.Clipper();
  const sp = toPaths(subject);
  const cp = toPaths(clip);
  if (sp.length) c.AddPaths(sp, ClipperLib.PolyType.ptSubject, true);
  if (cp.length) c.AddPaths(cp, ClipperLib.PolyType.ptClip, true);
  const tree = new ClipperLib.PolyTree();
  c.Execute(clipType, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return fromPolyTree(tree);
}

export function unionGeometry(...sets: PolygonGeom[][]): PolygonGeom[] {
  const all = sets.flat();
  if (all.length === 0) return [];
  return execute(ClipperLib.ClipType.ctUnion, all, []);
}

export function differenceGeometry(subject: PolygonGeom[], clip: PolygonGeom[]): PolygonGeom[] {
  if (subject.length === 0) return [];
  if (clip.length === 0) return execute(ClipperLib.ClipType.ctUnion, subject, []);
  return execute(ClipperLib.ClipType.ctDifference, subject, clip);
}

export function intersectGeometry(subject: PolygonGeom[], clip: PolygonGeom[]): PolygonGeom[] {
  if (subject.length === 0 || clip.length === 0) return [];
  return execute(ClipperLib.ClipType.ctIntersection, subject, clip);
}

/** Grow (positive delta) or shrink (negative delta) polygons with rounded corners. */
export function offsetGeometry(geoms: PolygonGeom[], delta: number, arcTolerance = 0.02): PolygonGeom[] {
  if (geoms.length === 0) return [];
  const co = new ClipperLib.ClipperOffset(2, arcTolerance * CLIPPER_SCALE);
  co.AddPaths(toPaths(geoms), ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
  const tree = new ClipperLib.PolyTree();
  co.Execute(tree, delta * CLIPPER_SCALE);
  return fromPolyTree(tree);
}

/** Convert a freehand stroke (polyline + brush width) into polygons with round caps. */
export function strokeToGeometry(points: Vec2[], width: number, arcTolerance = 0.02): PolygonGeom[] {
  if (points.length === 0 || width <= 0) return [];
  const pts = points.length === 1 ? [points[0], { x: points[0].x + 1e-3, y: points[0].y }] : points;
  const co = new ClipperLib.ClipperOffset(2, arcTolerance * CLIPPER_SCALE);
  co.AddPath(toPath(pts), ClipperLib.JoinType.jtRound, ClipperLib.EndType.etOpenRound);
  const tree = new ClipperLib.PolyTree();
  co.Execute(tree, (width / 2) * CLIPPER_SCALE);
  return fromPolyTree(tree);
}

export function geometriesEqual(a: PolygonGeom[], b: PolygonGeom[], tolerance: number): boolean {
  const diff1 = geometryArea(differenceGeometry(a, b));
  const diff2 = geometryArea(differenceGeometry(b, a));
  const scale = Math.max(geometryArea(a), geometryArea(b), 1e-9);
  return (diff1 + diff2) / scale <= tolerance;
}

// ---------------------------------------------------------------------------------------------
// Triangulation
// ---------------------------------------------------------------------------------------------

export interface Triangulation {
  /** Flat [x0, y0, x1, y1, ...] in map coordinates. */
  vertices: number[];
  /** Triangle vertex indices. Each triangle has a positive shoelace orientation. */
  indices: number[];
}

export function triangulatePolygon(poly: PolygonGeom): Triangulation {
  const vertices: number[] = [];
  const holeIndices: number[] = [];
  const outer = orientRing(poly.outer, true);
  for (const p of outer) vertices.push(p.x, p.y);
  for (const h of poly.holes) {
    holeIndices.push(vertices.length / 2);
    for (const p of orientRing(h, false)) vertices.push(p.x, p.y);
  }
  const raw = earcut(vertices, holeIndices.length ? holeIndices : undefined, 2);
  const indices: number[] = [];
  for (let i = 0; i < raw.length; i += 3) {
    const a = raw[i];
    const b = raw[i + 1];
    const c = raw[i + 2];
    const area =
      (vertices[b * 2] - vertices[a * 2]) * (vertices[c * 2 + 1] - vertices[a * 2 + 1]) -
      (vertices[c * 2] - vertices[a * 2]) * (vertices[b * 2 + 1] - vertices[a * 2 + 1]);
    if (Math.abs(area) < 1e-12) continue;
    if (area > 0) indices.push(a, b, c);
    else indices.push(a, c, b);
  }
  return { vertices, indices };
}

export function triangulateGeometry(geoms: PolygonGeom[]): Triangulation {
  const out: Triangulation = { vertices: [], indices: [] };
  for (const g of geoms) {
    const t = triangulatePolygon(g);
    const base = out.vertices.length / 2;
    out.vertices.push(...t.vertices);
    for (const i of t.indices) out.indices.push(i + base);
  }
  return out;
}

export function snap(value: number, grid: number): number {
  return grid > 0 ? Math.round(value / grid) * grid : value;
}

export function snapPoint(p: Vec2, grid: number): Vec2 {
  return { x: snap(p.x, grid), y: snap(p.y, grid) };
}
