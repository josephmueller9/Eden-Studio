import { describe, expect, it } from 'vitest';
import {
  analyzeImage,
  convertImport,
  createProject,
  enableSystem,
  geometryArea,
  isGeometrySelfSymmetric,
  listAmbiguities,
  traceMask,
  ringsToPolygons,
  signedArea,
  suggestCategory,
  transformPoint,
  unionGeometry,
  type ImportAssignments,
} from '../src/index.js';
import { loadPng, raster } from './helpers.js';

const WHITE: [number, number, number] = [255, 255, 255];
const GREEN: [number, number, number] = [127, 201, 127];
const GREY: [number, number, number] = [60, 60, 60];

describe('outline tracing', () => {
  it('traces a square with a hole exactly', () => {
    const inside = (x: number, y: number) => x >= 2 && x < 8 && y >= 2 && y < 8 && !(x >= 4 && x < 6 && y >= 4 && y < 6);
    const rings = traceMask(inside, { minX: 0, minY: 0, maxX: 9, maxY: 9 });
    const polys = ringsToPolygons(rings);
    expect(polys).toHaveLength(1);
    expect(polys[0].holes).toHaveLength(1);
    expect(Math.abs(signedArea(polys[0].outer))).toBe(36);
    expect(Math.abs(signedArea(polys[0].holes[0]))).toBe(4);
    expect(polys[0].outer).toHaveLength(4); // collinear points removed
  });

  it('keeps diagonally touching pixels in one loop', () => {
    const inside = (x: number, y: number) => (x === 0 && y === 0) || (x === 1 && y === 1);
    const rings = traceMask(inside, { minX: 0, minY: 0, maxX: 1, maxY: 1 });
    expect(rings).toHaveLength(1);
  });
});

describe('smart map import on synthetic images', () => {
  const img = raster(100, 100, (x, y) => (x >= 20 && x < 80 && y >= 20 && y < 80 ? (x >= 45 && x < 55 ? GREY : GREEN) : WHITE));

  it('finds the dominant colors and regions', () => {
    const a = analyzeImage(img, { workingResolution: 100, mapWidth: 100, mapHeight: 100 });
    expect(a.clusters).toHaveLength(3);
    // white surrounding, two green halves, one grey wall
    expect(a.regions).toHaveLength(4);
  });

  it('asks about every unassigned color and converts with preserved proportions', () => {
    const project = createProject('t');
    enableSystem(project, 'map-designer');
    const a = analyzeImage(img, { workingResolution: 100, mapWidth: 50, mapHeight: 50 });
    const amb = listAmbiguities(a, { colors: {}, regions: {} }, project.categories);
    expect(amb.filter((x) => x.kind === 'unassigned-color')).toHaveLength(3);
    const byColor = (hex: string) => a.clusters.find((c) => c.color.toLowerCase() === hex)!;
    const green = a.clusters.find((c) => c.lab[1] < -20)!;
    const grey = a.clusters.find((c) => c.lab[0] < 40)!;
    const white = a.clusters.find((c) => c.lab[0] > 95)!;
    expect(byColor).toBeDefined();
    const assignments: ImportAssignments = { colors: { [green.id]: 'cat_walkable', [grey.id]: 'cat_wall', [white.id]: 'ignore' }, regions: {} };
    expect(listAmbiguities(a, assignments, project.categories)).toHaveLength(0);
    const res = convertImport({ analysis: a, assignments, categories: project.categories, map: project.maps[0], assetId: 'ast_1', fileName: 'x.png' });
    const walk = res.shapes.filter((s) => s.categoryId === 'cat_walkable');
    const wall = res.shapes.filter((s) => s.categoryId === 'cat_wall');
    expect(walk).toHaveLength(2); // separately selectable objects
    expect(wall).toHaveLength(1);
    // 50 x 60 px at 0.5 m/px = 25 x 30 m... green halves are 25 px x 60 px each -> 12.5 x 30 m
    expect(geometryArea(walk.flatMap((s) => s.geometry))).toBeCloseTo(2 * 12.5 * 30, 0);
    expect(geometryArea(wall[0].geometry)).toBeCloseTo(5 * 30, 0);
    expect(res.record.colorAssignments[grey.id]).toBe('cat_wall');
  });

  it('turns small marks of entity categories into entities at their centroid', () => {
    const dots = raster(100, 100, (x, y) => (Math.hypot(x - 30.5, y - 70.5) < 3 ? [31, 79, 216] : GREEN));
    const project = createProject('t');
    enableSystem(project, 'map-designer');
    const a = analyzeImage(dots, { workingResolution: 100, mapWidth: 100, mapHeight: 100 });
    const blue = a.clusters.find((c) => c.lab[2] < -30)!;
    const green = a.clusters.find((c) => c !== blue)!;
    const res = convertImport({
      analysis: a,
      assignments: { colors: { [blue.id]: 'cat_turret', [green.id]: 'cat_walkable' }, regions: {} },
      categories: project.categories,
      map: project.maps[0],
      assetId: 'a',
      fileName: 'f',
    });
    expect(res.entities).toHaveLength(1);
    expect(res.entities[0].typeId).toBe('turret');
    expect(res.entities[0].position.x).toBeCloseTo(31, 1); // pixel-corner coordinates: pixel i spans [i, i+1]
    expect(res.entities[0].position.y).toBeCloseTo(71, 1);
  });

  it('suggests (but never applies) categories by color', () => {
    const project = createProject('t');
    const a = analyzeImage(img, { workingResolution: 100 });
    const grey = a.clusters.find((c) => c.lab[0] < 40)!;
    expect(suggestCategory(grey.lab, project.categories)?.categoryId).toBe('cat_wall');
  });
});

describe('smart map import on the representative MOBA test maps', () => {
  // Simulates the developer's answers: each detected color is matched to the drawing color it came from.
  const DRAWN: [number[], string][] = [
    [[255, 255, 255], 'ignore'],
    [[127, 201, 127], 'cat_walkable'],
    [[172, 213, 83], 'cat_walkable'], // yellow highlighter over grass
    [[60, 60, 60], 'cat_wall'],
    [[74, 144, 217], 'cat_water'],
    [[31, 79, 216], 'cat_blue_turret'],
    [[109, 134, 140], 'cat_blue_turret'], // highlighter over a blue turret
    [[216, 31, 31], 'cat_red_turret'],
    [[255, 140, 0], 'cat_camp'],
    [[255, 205, 0], 'cat_spawn'],
  ];
  function assignByColor(a: ReturnType<typeof analyzeImage>): ImportAssignments {
    const colors: Record<string, string> = {};
    for (const c of a.clusters) {
      let best = 'ignore';
      let bestD = Infinity;
      for (const [rgb, cat] of DRAWN) {
        const d = core.deltaE(c.lab, core.rgbToLab(rgb as [number, number, number]));
        if (d < bestD) {
          bestD = d;
          best = cat;
        }
      }
      colors[c.id] = best;
    }
    return { colors, regions: {} };
  }

  function categories() {
    const project = createProject('t');
    project.categories.push(
      { id: 'cat_blue_turret', name: 'Blue turret', color: '#1f4fd8', kind: 'entity', entityTypeId: 'turret', properties: { team: 'blue' } },
      { id: 'cat_red_turret', name: 'Red turret', color: '#d81f1f', kind: 'entity', entityTypeId: 'turret', properties: { team: 'red' } },
    );
    return project;
  }

  for (const file of ['moba-clean.png', 'moba-handdrawn.png']) {
    it(`converts ${file} preserving layout and symmetry`, () => {
      const img = loadPng(`examples/maps/${file}`);
      const a = analyzeImage(img, { mapWidth: 120, mapHeight: 120 });
      expect(a.clusters.length).toBeGreaterThanOrEqual(8);
      expect(a.clusters.length).toBeLessThanOrEqual(14);
      const project = categories();
      enableSystem(project, 'map-designer');
      const assignments = assignByColor(a);
      // after assigning every color, only small-region confirmations / noise notices can remain
      const amb = listAmbiguities(a, assignments, project.categories, { unmatched: true, blends: true });
      expect(amb.every((x) => x.kind === 'small-region')).toBe(true);
      for (const x of amb) if (x.kind === 'small-region') assignments.regions[x.regionId] = 'merge';
      const res = convertImport({ analysis: a, assignments, categories: project.categories, map: project.maps[0], assetId: 'a', fileName: file });
      const turrets = res.entities.filter((e) => e.typeId === 'turret');
      expect(turrets.filter((t) => t.team === 'blue')).toHaveLength(6);
      expect(turrets.filter((t) => t.team === 'red')).toHaveLength(6);
      expect(res.entities.filter((e) => e.typeId === 'monster')).toHaveLength(4);
      expect(res.entities.filter((e) => e.typeId === 'player-spawn')).toHaveLength(2);
      // turret positions are mirrored by 180-degree rotation around the map center (within 1 m)
      for (const t of turrets.filter((x) => x.team === 'blue')) {
        const ideal = transformPoint(t.position, 'rotate-180', { x: 60, y: 60 });
        const nearest = Math.min(...turrets.filter((x) => x.team === 'red').map((r) => Math.hypot(r.position.x - ideal.x, r.position.y - ideal.y)));
        expect(nearest).toBeLessThan(1);
      }
      // walls: 4 blocks with the drawn area (2 x 70x50 px + 2 rotated quads ~ 2 x 3277 px) at 0.2 m/px
      const walls = unionGeometry(res.shapes.filter((s) => s.categoryId === 'cat_wall').flatMap((s) => s.geometry));
      expect(geometryArea(walls)).toBeGreaterThan(0.9 * (2 * 70 * 50 + 2 * 3277) * 0.04);
      expect(geometryArea(walls)).toBeLessThan(1.1 * (2 * 70 * 50 + 2 * 3277) * 0.04);
      const ground = unionGeometry(res.shapes.filter((s) => s.categoryId === 'cat_walkable').flatMap((s) => s.geometry));
      expect(geometryArea(ground)).toBeGreaterThan(3000);
      // markers are drawn on the ground: the ground continues under spawns and camps (no holes)
      for (const e of res.entities) expect(core.pointInGeometry(e.position, ground), `${e.name} stands on ground`).toBe(true);
      expect(res.warnings.some((w) => w.includes('entity marker'))).toBe(true);
      expect(isGeometrySelfSymmetric(walls, { type: 'rotate-180', origin: { x: 60, y: 60 }, mode: 'guided', overrides: {}, teamMap: {}, templateMap: {}, tolerance: 0.05 })).toBe(false); // strict check
      // relaxed symmetry: rotated walls overlap the original by > 90%
      const { intersectGeometry, transformGeometry } = await_import();
      const overlap = geometryArea(intersectGeometry(walls, transformGeometry(walls, 'rotate-180', { x: 60, y: 60 })));
      expect(overlap / geometryArea(walls)).toBeGreaterThan(0.9);
    });
  }
});

import * as core from '../src/index.js';
function await_import() {
  return core;
}
