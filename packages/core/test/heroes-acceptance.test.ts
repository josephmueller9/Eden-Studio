/**
 * Acceptance: Smart Map Import of the developer's Heroes of Eden map, with the developer's own answers.
 *
 * The image is the developer's and is not published with the repository: put it at
 * examples/maps/private/heroes-of-eden.png to run this test (it is skipped otherwise).
 *
 * Answers given by the developer (2026-12-10):
 *   - red / cyan dots on the tan lanes: red / blue team turrets
 *   - red dots inside the jungle areas: monster camps
 *   - yellow dots at the tips of the black walls: lanterns (claimed by 3 hits, spells ignored, give vision,
 *     can be taken back any number of times)
 *   - curved lines in the top-right and bottom-left corners: decoration
 *   - bright green patches: brush (hides units)
 *   - blue diagonal band: river, walkable
 *   - MAGISTER and DRAGON: boss monsters (objectives)
 *   - short magenta marks where jungle meets lane: entrances
 * From the map's own legend: the dark lines are boundary lines, not walls.
 * Read from the drawing (not separately confirmed): tan = lane, black = wall, pink / light blue / mint = jungle
 * ground, and the remaining dark-red, white and shading colors are details of the emblems and dots.
 *
 * Region decisions are made the way the developer makes them in the import wizard: the corner arcs are
 * picked and marked as detail, the DRAGON emblem (drawn as many stripes) is selected with a box and marked
 * as a boss, red dots standing in the jungle are marked as camps, and every question is answered.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  IGNORE,
  MERGE,
  OUTLINE,
  analyzeImage,
  convertImport,
  createProject,
  defaultTeams,
  deltaE,
  effectiveRegionCategory,
  enableSystem,
  geometryArea,
  hexToRgb,
  importReferencePlacement,
  listAmbiguities,
  rgbToLab,
  unionGeometry,
  type ImportAssignments,
  type SemanticCategory,
} from '../src/index.js';
import { loadPng, ROOT } from './helpers.js';

const IMAGE = 'examples/maps/private/heroes-of-eden.png';
const present = existsSync(join(ROOT, IMAGE));

const CATEGORIES: SemanticCategory[] = [
  { id: 'cat_river', name: 'River', color: '#3ab0fa', kind: 'area', surface: 'walkable', properties: {} },
  { id: 'cat_red_turret', name: 'Red turret', color: '#f8100a', kind: 'entity', entityTypeId: 'turret', properties: { team: 'red' } },
  { id: 'cat_blue_turret', name: 'Blue turret', color: '#08dffa', kind: 'entity', entityTypeId: 'turret', properties: { team: 'blue' } },
  { id: 'cat_boss', name: 'Boss', color: '#f56b69', kind: 'entity', entityTypeId: 'boss', properties: {} },
  {
    id: 'cat_lantern',
    name: 'Lantern',
    color: '#f7f610',
    kind: 'entity',
    entityTypeId: 'capture-point',
    properties: { hitsToClaim: 3, spellsCount: false, reclaimable: true },
  },
  { id: 'cat_entrance', name: 'Entrance', color: '#e2157e', kind: 'entity', entityTypeId: 'custom', properties: {} },
];

/** Meaning of each color drawn on the map (matched to the detected colors by nearest color). */
const MEANING: Record<string, string> = {
  '#fce5c5': 'cat_road', // lanes
  '#101415': 'cat_wall',
  '#fcb6d5': 'cat_walkable', // jungle (pink)
  '#86cefa': 'cat_walkable', // jungle (light blue)
  '#c2fcd3': 'cat_walkable', // jungle (mint)
  '#6cd611': 'cat_grove', // brush
  '#3ab0fa': 'cat_river',
  '#1e3d53': OUTLINE, // boundary line, not a wall
  '#f8100a': 'cat_red_turret',
  '#08dffa': 'cat_blue_turret',
  '#0df0f6': 'cat_blue_turret',
  '#f56b69': 'cat_boss', // MAGISTER
  '#f7f610': 'cat_lantern',
  '#e2157e': 'cat_entrance',
  // details of the emblems and dots, highlights and shading
  '#941817': MERGE,
  '#c74342': MERGE,
  '#561818': MERGE,
  '#262408': MERGE,
  '#e4e42d': MERGE,
  '#3fc2d0': MERGE,
  '#fafbfa': MERGE,
};

describe.skipIf(!present)('Heroes of Eden map (developer acceptance)', () => {
  it('imports the map as drawn, with the developer’s meanings', () => {
    const source = loadPng(IMAGE);
    const project = createProject('Heroes of Eden');
    enableSystem(project, 'map-designer');
    project.teams.push(...defaultTeams());
    project.categories.push(...CATEGORIES);
    const categories = project.categories;

    // 1. the map is the framed part; the legend under it is left out (asked, answered yes)
    const first = analyzeImage(source, { mapWidth: 120, mapHeight: 120 });
    const crop = first.suggestedCrop!;
    expect(crop).toBeDefined();
    expect(crop.y + crop.height).toBeLessThan(1150); // the legend starts at about y = 1160
    const a = analyzeImage(source, { mapWidth: 120, mapHeight: Math.round(((120 * crop.height) / crop.width) * 100) / 100, crop });

    // 2. a meaning for every color
    const colors: Record<string, string> = {};
    for (const c of a.clusters) {
      let best: string | undefined;
      let bd = 10;
      for (const [hex, v] of Object.entries(MEANING)) {
        const d = deltaE(c.lab, rgbToLab(hexToRgb(hex)));
        if (d < bd) {
          bd = d;
          best = v;
        }
      }
      expect(best, `meaning for ${c.color}`).toBeDefined();
      colors[c.id] = best!;
    }
    const regions: Record<string, string> = {};
    const assign: ImportAssignments = { colors, regions };
    const toA = (sx: number, sy: number) => ({ x: ((sx - crop.x) * a.width) / crop.width, y: ((sy - crop.y) * a.height) / crop.height });

    // 3. corrections, region by region
    // the corner arcs are decoration: each arc piece (not the lane, not a dot) is marked as a detail
    const corners = [
      [toA(1010, 134), toA(1130, 254)],
      [toA(127, 1005), toA(247, 1125)],
    ];
    for (const r of a.regions) {
      const inCorner = corners.some(([p, q]) => r.centroid.x >= p.x && r.centroid.x <= q.x && r.centroid.y >= p.y && r.centroid.y <= q.y);
      if (!inCorner || colors[r.clusterId] === 'cat_road') continue;
      const fill = r.pixelCount / ((r.bbox.maxX - r.bbox.minX + 1) * (r.bbox.maxY - r.bbox.minY + 1));
      if (r.pixelCount > 20 && fill < 0.45) regions[r.id] = MERGE;
    }
    // the DRAGON emblem, drawn as many stripes, is selected with a box and marked as a boss
    const [d0, d1] = [toA(756, 756), toA(900, 900)];
    let dragonPieces = 0;
    for (const r of a.regions) {
      if (r.bbox.minX >= d0.x && r.bbox.maxX <= d1.x && r.bbox.minY >= d0.y && r.bbox.maxY <= d1.y) {
        regions[r.id] = 'cat_boss';
        dragonPieces++;
      }
    }
    expect(dragonPieces).toBeGreaterThan(10);
    // red dots standing in the jungle are monster camps (the ones on the lanes stay red turrets)
    const catById = new Map(categories.map((c) => [c.id, c]));
    for (const r of a.regions) {
      if (regions[r.id] || colors[r.clusterId] !== 'cat_red_turret') continue;
      const around = new Map<string, number>();
      for (let y = r.bbox.minY - 4; y <= r.bbox.maxY + 4; y++) {
        for (let x = r.bbox.minX - 4; x <= r.bbox.maxX + 4; x++) {
          if (x < 0 || y < 0 || x >= a.width || y >= a.height) continue;
          const c = effectiveRegionCategory(a, assign, a.regions[a.regionMap[y * a.width + x]]);
          if (!c || c === OUTLINE || c === MERGE || c === IGNORE || catById.get(c)?.kind === 'entity') continue;
          around.set(c, (around.get(c) ?? 0) + 1);
        }
      }
      const ground = [...around].sort((p, q) => q[1] - p[1])[0]?.[0];
      if (ground && ground !== 'cat_road') regions[r.id] = 'cat_camp';
    }

    // 4. Eden Studio's questions, all answered: labels inside emblems are part of them, rings around dots are
    //    outlines, specks are noise
    const questions = listAmbiguities(a, assign, categories, { unmatched: true, blends: true });
    const kinds = new Set(questions.map((q) => q.kind));
    expect([...kinds].every((k) => k === 'small-region' || k === 'inside-marker' || k === 'marker-outline')).toBe(true);
    expect(kinds.has('inside-marker')).toBe(true); // MAGISTER's lettering
    expect(kinds.has('marker-outline')).toBe(true); // rings around the turret dots
    for (const q of questions) if ('regionId' in q) regions[q.regionId] = MERGE;
    expect(listAmbiguities(a, assign, categories, { unmatched: true, blends: true })).toHaveLength(0);

    // 5. the result
    const res = convertImport({ analysis: a, assignments: assign, categories, map: project.maps[0], assetId: 'hoe', fileName: 'heroes-of-eden.png' });
    const of = (typeId: string, team?: string) => res.entities.filter((e) => e.typeId === typeId && (team === undefined || e.team === team));
    expect(of('turret', 'red')).toHaveLength(13);
    expect(of('turret', 'blue')).toHaveLength(13);
    expect(of('monster')).toHaveLength(12);
    expect(of('capture-point')).toHaveLength(12);
    expect(of('custom')).toHaveLength(4); // entrances
    expect(of('boss')).toHaveLength(2);
    expect(res.entities).toHaveLength(13 + 13 + 12 + 12 + 4 + 2);
    // the bosses stand where MAGISTER (462, 473) and DRAGON (828, 828) are drawn, within 2 m
    const at = (sx: number, sy: number) => ({ x: ((sx - crop.x) * a.settings.mapWidth) / crop.width, y: ((sy - crop.y) * a.settings.mapHeight) / crop.height });
    for (const [sx, sy] of [
      [462, 473],
      [828, 828],
    ]) {
      const p = at(sx, sy);
      expect(Math.min(...of('boss').map((b) => Math.hypot(b.position.x - p.x, b.position.y - p.y)))).toBeLessThan(2);
    }
    // the map is drawn with 180-degree symmetry: every blue turret has a red one where the rotation puts it
    // (hand-drawn, so within 4 m), and camps and lanterns map onto each other
    const W = a.settings.mapWidth;
    const H = a.settings.mapHeight;
    const nearestRotated = (p: { x: number; y: number }, others: { position: { x: number; y: number } }[]) =>
      Math.min(...others.map((o) => Math.hypot(o.position.x - (W - p.x), o.position.y - (H - p.y))));
    for (const t of of('turret', 'blue')) expect(nearestRotated(t.position, of('turret', 'red'))).toBeLessThan(4);
    for (const c of of('monster')) expect(nearestRotated(c.position, of('monster'))).toBeLessThan(4);
    for (const l of of('capture-point')) expect(nearestRotated(l.position, of('capture-point'))).toBeLessThan(4);
    // lanterns carry the developer's configuration
    expect(of('capture-point')[0].overrides).toEqual(expect.objectContaining({ hitsToClaim: 3, spellsCount: false, reclaimable: true }));

    // areas: lanes, walls, jungle, river, brush; boundary lines leave no gaps
    const area = (cat: string) => geometryArea(unionGeometry(res.shapes.filter((s) => s.categoryId === cat).flatMap((s) => s.geometry)));
    expect(res.shapes.filter((s) => s.categoryId === 'cat_road').length).toBeGreaterThan(0);
    expect(res.shapes.filter((s) => s.categoryId === 'cat_wall').length).toBeGreaterThan(15);
    expect(res.shapes.filter((s) => s.categoryId === 'cat_river').length).toBeGreaterThan(0);
    expect(res.zones.filter((z) => z.zoneType === 'grove').length).toBeGreaterThan(10);
    // brush zones provide their own ground
    const covered = geometryArea(unionGeometry([...res.shapes.flatMap((s) => s.geometry), ...res.zones.flatMap((z) => z.geometry)]));
    expect(area('cat_road') + area('cat_wall') + area('cat_walkable') + area('cat_river')).toBeLessThan(covered);
    // everything inside the frame except its rounded outer corners
    expect(covered / (W * H)).toBeGreaterThan(0.97);
    // the stored image lines up with the map
    const ref = importReferencePlacement(a);
    expect(ref.x).toBeLessThan(0);
    expect(ref.width).toBeGreaterThan(W);
    expect(res.record.settings.crop).toEqual(crop);
  });
});
