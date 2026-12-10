import { describe, expect, it } from 'vitest';
import {
  differenceGeometry,
  geometryArea,
  offsetGeometry,
  pointInGeometry,
  rectPolygon,
  signedArea,
  simplifyRing,
  strokeToGeometry,
  triangulateGeometry,
  unionGeometry,
} from '../src/index.js';

describe('geometry', () => {
  it('unions overlapping rectangles exactly', () => {
    const u = unionGeometry([rectPolygon(0, 0, 10, 10), rectPolygon(5, 0, 10, 10)]);
    expect(u).toHaveLength(1);
    expect(geometryArea(u)).toBeCloseTo(150, 6);
  });

  it('subtracts to create holes with correct orientation', () => {
    const d = differenceGeometry([rectPolygon(0, 0, 10, 10)], [rectPolygon(3, 3, 4, 4)]);
    expect(d).toHaveLength(1);
    expect(d[0].holes).toHaveLength(1);
    expect(signedArea(d[0].outer)).toBeGreaterThan(0);
    expect(signedArea(d[0].holes[0])).toBeLessThan(0);
    expect(geometryArea(d)).toBeCloseTo(84, 6);
    expect(pointInGeometry({ x: 5, y: 5 }, d)).toBe(false);
    expect(pointInGeometry({ x: 1, y: 1 }, d)).toBe(true);
  });

  it('buffers a brush stroke into a round-capped polygon', () => {
    const g = strokeToGeometry([{ x: 0, y: 0 }, { x: 10, y: 0 }], 2);
    // rectangle 10 x 2 plus a full circle of radius 1
    expect(Math.abs(geometryArea(g) - (20 + Math.PI)) / (20 + Math.PI)).toBeLessThan(0.01); // round caps are polygonal
  });

  it('shrinks polygons with negative offsets', () => {
    const g = offsetGeometry([rectPolygon(0, 0, 10, 10)], -1);
    expect(geometryArea(g)).toBeCloseTo(64, 3);
  });

  it('triangulates polygons with holes covering exactly their area', () => {
    const d = differenceGeometry([rectPolygon(0, 0, 10, 10)], [rectPolygon(3, 3, 4, 4)]);
    const t = triangulateGeometry(d);
    let area = 0;
    for (let i = 0; i < t.indices.length; i += 3) {
      const [a, b, c] = [t.indices[i], t.indices[i + 1], t.indices[i + 2]];
      const s =
        ((t.vertices[b * 2] - t.vertices[a * 2]) * (t.vertices[c * 2 + 1] - t.vertices[a * 2 + 1]) -
          (t.vertices[c * 2] - t.vertices[a * 2]) * (t.vertices[b * 2 + 1] - t.vertices[a * 2 + 1])) /
        2;
      expect(s).toBeGreaterThan(0); // consistent winding
      area += s;
    }
    expect(area).toBeCloseTo(84, 6);
  });

  it('simplifies staircase outlines but keeps corners', () => {
    const ring = [];
    for (let i = 0; i < 10; i++) ring.push({ x: i, y: 0 });
    ring.push({ x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 });
    const s = simplifyRing(ring, 0.5);
    expect(s.length).toBe(4);
  });
});
