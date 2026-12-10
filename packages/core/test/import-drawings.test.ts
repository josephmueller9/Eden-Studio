/**
 * Smart Map Import on hand-made drawings: boundary lines, details drawn on top of areas, markers drawn in
 * several pieces or with an outline, and a map drawn on a page with a legend around it.
 */
import { describe, expect, it } from 'vitest';
import {
  IGNORE,
  MERGE,
  OUTLINE,
  analyzeImage,
  convertImport,
  createProject,
  enableSystem,
  geometryArea,
  importReferencePlacement,
  listAmbiguities,
  type ImportAnalysis,
  type ImportAssignments,
} from '../src/index.js';
import { loadPng, raster } from './helpers.js';

type Rgb = [number, number, number];
const WHITE: Rgb = [255, 255, 255];
const GREEN: Rgb = [127, 201, 127];
const TAN: Rgb = [252, 229, 197];
const NAVY: Rgb = [30, 61, 83];
const BLACK: Rgb = [16, 20, 21];
const RED: Rgb = [245, 107, 105];
const DARK_RED: Rgb = [148, 24, 23];
const CYAN: Rgb = [8, 223, 250];

function setup() {
  const project = createProject('t');
  enableSystem(project, 'map-designer');
  return project;
}

/** Cluster id of the color nearest to an RGB value. */
function cluster(a: ImportAnalysis, rgb: Rgb): string {
  const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  let best = a.clusters[0];
  let bd = Infinity;
  for (const c of a.clusters) {
    const v = hex(c.color);
    const d = (v[0] - rgb[0]) ** 2 + (v[1] - rgb[1]) ** 2 + (v[2] - rgb[2]) ** 2;
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best.id;
}

function convert(a: ImportAnalysis, assignments: ImportAssignments) {
  const project = setup();
  return convertImport({ analysis: a, assignments, categories: project.categories, map: project.maps[0], assetId: 'a', fileName: 'f.png' });
}

const settings = { workingResolution: 100, mapWidth: 100, mapHeight: 100 };

describe('boundary lines', () => {
  // green on the left, tan on the right, a navy line (4 px) between them
  const img = raster(100, 100, (x) => (x < 48 ? GREEN : x < 52 ? NAVY : TAN));

  it('without the boundary answer, the line is a gap between the areas', () => {
    const a = analyzeImage(img, settings);
    const res = convert(a, { colors: { [cluster(a, GREEN)]: 'cat_walkable', [cluster(a, TAN)]: 'cat_road', [cluster(a, NAVY)]: IGNORE }, regions: {} });
    const total = geometryArea(res.shapes.flatMap((s) => s.geometry));
    expect(total).toBeCloseTo(96 * 100, 0);
  });

  it('a boundary line is shared out between the areas on each side, leaving no gap', () => {
    const a = analyzeImage(img, settings);
    const assignments: ImportAssignments = { colors: { [cluster(a, GREEN)]: 'cat_walkable', [cluster(a, TAN)]: 'cat_road', [cluster(a, NAVY)]: OUTLINE }, regions: {} };
    expect(listAmbiguities(a, assignments, setup().categories)).toHaveLength(0);
    const res = convert(a, assignments);
    expect(res.shapes).toHaveLength(2);
    const walk = geometryArea(res.shapes.find((s) => s.categoryId === 'cat_walkable')!.geometry);
    const road = geometryArea(res.shapes.find((s) => s.categoryId === 'cat_road')!.geometry);
    expect(walk + road).toBeCloseTo(100 * 100, 0);
    expect(walk).toBeCloseTo(50 * 100, 0); // the line is split down its middle
    expect(road).toBeCloseTo(50 * 100, 0);
  });
});

describe('details drawn on top of an area', () => {
  // a green field with black "text" marks drawn on it
  const text = (x: number, y: number) => y >= 40 && y < 46 && x >= 30 && x < 70 && x % 6 < 3;
  const img = raster(100, 100, (x, y) => (text(x, y) ? BLACK : GREEN));

  it('a color answered "part of the drawing around it" merges every mark of that color', () => {
    const a = analyzeImage(img, settings);
    const assignments: ImportAssignments = { colors: { [cluster(a, GREEN)]: 'cat_walkable', [cluster(a, BLACK)]: MERGE }, regions: {} };
    expect(listAmbiguities(a, assignments, setup().categories)).toHaveLength(0);
    const res = convert(a, assignments);
    expect(res.shapes).toHaveLength(1);
    expect(res.shapes[0].categoryId).toBe('cat_walkable');
    expect(geometryArea(res.shapes[0].geometry)).toBeCloseTo(100 * 100, 0);
  });

  it('a region answer still overrides its color', () => {
    const a = analyzeImage(img, settings);
    const mark = a.regions.find((r) => r.clusterId === cluster(a, BLACK))!;
    const res = convert(a, { colors: { [cluster(a, GREEN)]: 'cat_walkable', [cluster(a, BLACK)]: MERGE }, regions: { [mark.id]: 'cat_wall' } });
    expect(res.shapes.filter((s) => s.categoryId === 'cat_wall')).toHaveLength(1);
  });
});

describe('markers drawn in several pieces', () => {
  // an emblem on green ground: a red outer ring, a dark-red band, a red inner disk with a black label
  const emblem = (x: number, y: number): Rgb => {
    const d = Math.hypot(x - 49.5, y - 49.5);
    if (d >= 16) return GREEN;
    if (d >= 12) return RED;
    if (d >= 9) return DARK_RED;
    if (y >= 48 && y < 52 && x >= 44 && x < 56) return BLACK;
    return RED;
  };
  const img = raster(100, 100, emblem);

  it('asks whether a spot inside a marker is part of it, and joins the pieces into one entity', () => {
    const a = analyzeImage(img, settings);
    const colors = { [cluster(a, GREEN)]: 'cat_walkable', [cluster(a, RED)]: 'cat_objective', [cluster(a, DARK_RED)]: MERGE, [cluster(a, BLACK)]: 'cat_wall' };
    expect(a.regions.filter((r) => r.clusterId === cluster(a, RED))).toHaveLength(2); // ring and disk are separate regions
    const amb = listAmbiguities(a, { colors, regions: {} }, setup().categories);
    const label = a.regions.find((r) => r.clusterId === cluster(a, BLACK))!;
    expect(amb).toEqual([expect.objectContaining({ kind: 'inside-marker', regionId: label.id, suggestion: 'merge' })]);
    expect(amb[0].message).toContain('inside an objective marker');

    const res = convert(a, { colors, regions: { [label.id]: MERGE } });
    expect(res.entities).toHaveLength(1);
    expect(res.entities[0].typeId).toBe('objective');
    expect(res.entities[0].position.x).toBeCloseTo(50, 0);
    expect(res.entities[0].position.y).toBeCloseTo(50, 0);
    // the ground under the whole emblem is the field around it: no hole, no wall
    expect(res.shapes.filter((s) => s.categoryId === 'cat_wall')).toHaveLength(0);
    const walk = res.shapes.filter((s) => s.categoryId === 'cat_walkable');
    expect(geometryArea(walk.flatMap((s) => s.geometry))).toBeCloseTo(100 * 100, 0);
    expect(res.warnings.join(' ')).toContain('joined into one entity');
  });
});

describe('outlines around markers', () => {
  // a cyan dot with a black ring, on a tan lane
  const img = raster(100, 100, (x, y) => {
    const d = Math.hypot(x - 49.5, y - 49.5);
    return d < 7 ? CYAN : d < 10 ? BLACK : TAN;
  });

  it('asks whether a thin ring around a marker is only its outline', () => {
    const a = analyzeImage(img, settings);
    const colors = { [cluster(a, TAN)]: 'cat_road', [cluster(a, CYAN)]: 'cat_turret', [cluster(a, BLACK)]: 'cat_wall' };
    const amb = listAmbiguities(a, { colors, regions: {} }, setup().categories);
    const ring = a.regions.find((r) => r.clusterId === cluster(a, BLACK))!;
    expect(amb).toEqual([expect.objectContaining({ kind: 'marker-outline', regionId: ring.id, suggestion: 'merge' })]);

    const before = convert(a, { colors, regions: {} });
    expect(before.shapes.filter((s) => s.categoryId === 'cat_wall')).toHaveLength(1); // a wall ring around the turret

    const res = convert(a, { colors, regions: { [ring.id]: MERGE } });
    expect(res.entities).toHaveLength(1);
    expect(res.shapes.filter((s) => s.categoryId === 'cat_wall')).toHaveLength(0);
    const road = res.shapes.filter((s) => s.categoryId === 'cat_road');
    expect(geometryArea(road.flatMap((s) => s.geometry))).toBeCloseTo(100 * 100, 0);
  });

  it('does not take a wide area around a marker for an outline', () => {
    const big = raster(100, 100, (x, y) => (Math.hypot(x - 49.5, y - 49.5) < 7 ? CYAN : x > 20 && x < 80 && y > 20 && y < 80 ? BLACK : TAN));
    const a = analyzeImage(big, settings);
    const colors = { [cluster(a, TAN)]: 'cat_road', [cluster(a, CYAN)]: 'cat_turret', [cluster(a, BLACK)]: 'cat_wall' };
    expect(listAmbiguities(a, { colors, regions: {} }, setup().categories).filter((x) => x.kind === 'marker-outline')).toHaveLength(0);
  });
});

describe('the map inside a page', () => {
  // a framed map with a legend line under it, on white paper
  const page = raster(120, 100, (x, y) => {
    if (x >= 20 && x < 80 && y >= 10 && y < 80) return x < 50 ? GREEN : TAN;
    if (y >= 88 && y < 92 && x >= 30 && x < 70) return BLACK; // legend
    return WHITE;
  });

  it('suggests the framed map, and analyses only that part when asked', () => {
    const a = analyzeImage(page, { workingResolution: 120 });
    expect(a.suggestedCrop).toEqual({ x: 20, y: 10, width: 60, height: 70 });
    expect(a.crop).toEqual({ x: 0, y: 0, width: 120, height: 100 });

    const cropped = analyzeImage(page, { workingResolution: 120, crop: a.suggestedCrop });
    expect(cropped.crop).toEqual({ x: 20, y: 10, width: 60, height: 70 });
    expect(cropped.settings.crop).toEqual(cropped.crop);
    expect(cropped.suggestedCrop).toBeUndefined();
    expect(cropped.width / cropped.height).toBeCloseTo(60 / 70, 1);
    expect(cropped.clusters).toHaveLength(2); // no paper, no legend
    expect(cropped.sourceWidth).toBe(120); // the source image itself is kept whole
  });

  it('suggests nothing for a map that fills its image', () => {
    expect(analyzeImage(loadPng('examples/maps/moba-clean.png')).suggestedCrop).toBeUndefined();
    expect(analyzeImage(loadPng('examples/maps/moba-handdrawn.png')).suggestedCrop).toBeUndefined();
  });

  it('clamps a crop to the image and ignores one covering all of it', () => {
    const a = analyzeImage(page, { workingResolution: 120, crop: { x: -5, y: 90, width: 500, height: 50 } });
    expect(a.crop).toEqual({ x: 0, y: 90, width: 120, height: 10 });
    const whole = analyzeImage(page, { workingResolution: 120, crop: { x: 0, y: 0, width: 120, height: 100 } });
    expect(whole.settings.crop).toBeUndefined();
  });
});

describe('a map drawn on a page (examples/maps/moba-page.png)', () => {
  const source = loadPng('examples/maps/moba-page.png');
  const meaning: [Rgb, string][] = [
    [GREEN, 'cat_walkable'],
    [TAN, 'cat_road'],
    [NAVY, OUTLINE],
    [BLACK, 'cat_wall'],
    [RED, 'cat_objective'],
    [DARK_RED, MERGE],
    [CYAN, 'cat_turret'],
    [WHITE, IGNORE],
  ];

  it('imports only the framed map, with no gaps, one objective and four turrets on the lane', () => {
    const first = analyzeImage(source, { mapWidth: 120, mapHeight: 120 });
    expect(first.suggestedCrop).toBeDefined();
    const crop = first.suggestedCrop!;
    // the frame, not the legend under it
    expect(crop.y + crop.height).toBeLessThan(520);
    const a = analyzeImage(source, { mapWidth: 120, mapHeight: Math.round((120 * crop.height) / crop.width), crop });
    expect(a.clusters).toHaveLength(meaning.length);
    const colors = Object.fromEntries(meaning.map(([rgb, cat]) => [cluster(a, rgb), cat]));
    const categories = setup().categories;
    const amb = listAmbiguities(a, { colors, regions: {} }, categories, { unmatched: true, blends: true });
    const kinds = amb.map((x) => x.kind);
    expect(kinds.filter((k) => k === 'inside-marker')).toHaveLength(5); // the emblem's label letters
    expect(kinds.filter((k) => k === 'marker-outline')).toHaveLength(4); // a ring around each turret
    // the developer answers: the label is part of the emblem, the rings are outlines, the specks are noise
    const regions = Object.fromEntries(amb.flatMap((x) => ('regionId' in x ? [[x.regionId, MERGE]] : [])));
    expect(listAmbiguities(a, { colors, regions }, categories, { unmatched: true, blends: true })).toHaveLength(0);

    const res = convert(a, { colors, regions });
    expect(res.entities.filter((e) => e.typeId === 'turret')).toHaveLength(4);
    expect(res.entities.filter((e) => e.typeId === 'objective')).toHaveLength(1);
    expect(res.shapes.filter((s) => s.categoryId === 'cat_wall')).toHaveLength(2);
    // ground covers the whole map apart from the walls and the rounded corners of the frame
    const area = (cat: string) => geometryArea(res.shapes.filter((s) => s.categoryId === cat).flatMap((s) => s.geometry));
    const total = area('cat_walkable') + area('cat_road') + area('cat_wall');
    expect(total / (a.settings.mapWidth * a.settings.mapHeight)).toBeGreaterThan(0.995);
    // the objective stands where the emblem is drawn (170, 300 on the page)
    const objective = res.entities.find((e) => e.typeId === 'objective')!;
    const sx = a.settings.mapWidth / crop.width;
    expect(objective.position.x).toBeCloseTo((170 - crop.x) * sx, 0);
    expect(objective.position.y).toBeCloseTo((300 - crop.y) * (a.settings.mapHeight / crop.height), 0);
    // the stored source image is placed so that it lines up with the imported map
    const ref = importReferencePlacement(a);
    expect(ref.x).toBeCloseTo(-crop.x * sx, 6);
    expect(ref.width).toBeCloseTo(600 * sx, 6);
    expect(res.record.settings.crop).toEqual(crop);
  });
});

describe('specks of a marker color', () => {
  it('asks about a mark far smaller than the other marks of its kind, not about the marks themselves', () => {
    const img = raster(100, 100, (x, y) => {
      for (const [cx, cy] of [
        [20.5, 20.5],
        [50.5, 50.5],
        [80.5, 20.5],
      ])
        if (Math.hypot(x - cx, y - cy) < 6) return CYAN;
      return x >= 70 && x < 72 && y >= 80 && y < 82 ? CYAN : TAN; // a 2 x 2 speck
    });
    const a = analyzeImage(img, { ...settings, cleanupPasses: 0 });
    const colors = { [cluster(a, TAN)]: 'cat_road', [cluster(a, CYAN)]: 'cat_turret' };
    const amb = listAmbiguities(a, { colors, regions: {} }, setup().categories);
    const speck = a.regions.find((r) => r.clusterId === cluster(a, CYAN) && r.pixelCount === 4)!;
    expect(amb).toEqual([expect.objectContaining({ kind: 'small-region', regionId: speck.id })]);
    expect(amb[0].message).toContain('tiny turret mark');
    expect(convert(a, { colors, regions: { [speck.id]: MERGE } }).entities).toHaveLength(3);
  });
});
