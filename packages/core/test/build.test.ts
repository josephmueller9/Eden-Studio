import { describe, expect, it } from 'vitest';
import { buildManifest, fromEngine, pointInGeometry, rectPolygon, type BuildMesh } from '../src/index.js';
import { arenaProject, entity } from './helpers.js';

function triNormals(m: BuildMesh) {
  const out: { n: [number, number, number]; c: [number, number, number] }[] = [];
  for (let i = 0; i < m.triangles.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => m.triangles[i + k] * 3).map((o) => [m.vertices[o], m.vertices[o + 1], m.vertices[o + 2]]);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    out.push({
      n: [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]],
      c: [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3],
    });
  }
  return out;
}

describe('build manifest', () => {
  it('generates upward-facing ground with a hole for the wall', () => {
    const { project, map } = arenaProject();
    const m = buildManifest(project, map.id, { now: new Date(0) });
    const ground = m.meshes.find((x) => x.kind === 'ground')!;
    for (const t of triNormals(ground)) expect(t.n[1]).toBeGreaterThan(0);
    expect(m.walkableArea).toBeCloseTo(40 * 40 - 4 * 30, 3);
  });

  it('generates closed walls whose faces point outwards (Unity winding)', () => {
    const { project, map } = arenaProject();
    const m = buildManifest(project, map.id);
    const wall = m.meshes.find((x) => x.kind === 'wall')!;
    expect(wall.height).toBe(3);
    const wallGeom = [rectPolygon(18, 5, 4, 30)];
    for (const t of triNormals(wall)) {
      const len = Math.hypot(...t.n);
      const probe = { x: t.c[0] + (t.n[0] / len) * 0.05, z: t.c[2] + (t.n[2] / len) * 0.05 };
      if (Math.abs(t.n[1] / len) > 0.99) {
        expect(t.n[1]).toBeGreaterThan(0); // top cap
      } else {
        // a point just in front of a side face must lie outside the wall footprint
        expect(pointInGeometry(fromEngine(probe, m.mapHeight), wallGeom)).toBe(false);
      }
    }
  });

  it('converts coordinates so map north is +Z and keeps stable ids and hashes', () => {
    const { project, map } = arenaProject();
    entity(map, 'player-spawn', 5, 35, { team: 'blue', rotation: 90 });
    const a = buildManifest(project, map.id, { now: new Date(0) });
    const b = buildManifest(project, map.id, { now: new Date(1000) });
    expect(a.entities[0].position).toEqual({ x: 5, y: 0, z: 5 });
    expect(a.entities[0].yaw).toBe(90);
    expect(a.contentHash).toBe(b.contentHash);
    map.entities[0].position.x = 6;
    const c = buildManifest(project, map.id);
    expect(c.contentHash).not.toBe(a.contentHash);
    expect(c.meshes.map((x) => x.hash)).toEqual(a.meshes.map((x) => x.hash));
  });

  it('marks unsupported rules instead of dropping them', () => {
    const { project, map } = arenaProject();
    project.rules.push({ id: 'r', name: 'Phase', enabled: true, scope: { level: 'project' }, trigger: { type: 'boss.phase', params: {} }, conditionMode: 'all', conditions: [], actions: [] });
    const m = buildManifest(project, map.id);
    expect(m.rules[0].supported).toBe(false);
    expect(m.rules[0].unsupportedReason).toMatch(/boss changes phase/);
  });
});
