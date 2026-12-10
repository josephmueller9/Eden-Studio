import { describe, expect, it } from 'vitest';
import {
  acceptGhost,
  afterModify,
  applyTransform,
  createPath,
  deleteElements,
  duplicateElements,
  elementSymmetry,
  emptyRegionAt,
  eraseArea,
  eraseSymmetry,
  fillAt,
  geometryArea,
  geometryBounds,
  hitTest,
  paintArea,
  paintSymmetry,
  placeEntity,
  rectPolygon,
  reviewSymmetry,
  strokeToGeometry,
  createProject,
  createMap,
  enableSystem,
  type EdenProject,
  type GameMap,
} from '../src/index.js';

function setup(mode: 'off' | 'guided' | 'automatic' = 'off'): { project: EdenProject; map: GameMap } {
  const project = createProject('Edit test');
  enableSystem(project, 'teams');
  const map = createMap('M', 100, 100);
  map.symmetry.mode = mode;
  map.symmetry.type = 'rotate-180';
  map.symmetry.origin = { x: 50, y: 50 };
  map.symmetry.teamMap = { blue: 'red', red: 'blue' };
  project.maps.push(map);
  return { project, map: project.maps[0] };
}

const walk = { kind: 'category', categoryId: 'cat_walkable' } as const;
const wall = { kind: 'category', categoryId: 'cat_wall' } as const;

describe('painting', () => {
  it('creates, merges and paints over areas', () => {
    const { project, map } = setup();
    const a = paintArea(project, map, [rectPolygon(0, 0, 50, 50)], walk, { merge: true, paintOver: true });
    expect(a.created?.kind).toBe('shape');
    const b = paintArea(project, map, [rectPolygon(40, 0, 20, 20)], walk, { merge: true, paintOver: true });
    expect(b.merged?.id).toBe(a.created!.id);
    expect(map.shapes).toHaveLength(1);
    expect(geometryArea(map.shapes[0].geometry)).toBeCloseTo(2500 + 200, 3);
    // a wall painted over walkable ground removes the ground underneath
    paintArea(project, map, [rectPolygon(10, 10, 10, 10)], wall, { merge: true, paintOver: true });
    expect(map.shapes).toHaveLength(2);
    expect(geometryArea(map.shapes[0].geometry)).toBeCloseTo(2700 - 100, 3);
    // clipped to the map
    const c = paintArea(project, map, [rectPolygon(90, 90, 30, 30)], walk, { merge: false });
    expect(geometryArea(map.shapes.find((s) => s.id === c.created!.id)!.geometry)).toBeCloseTo(100, 3);
  });

  it('erases areas and removes shapes that become empty', () => {
    const { project, map } = setup();
    paintArea(project, map, [rectPolygon(0, 0, 10, 10)], walk);
    paintArea(project, map, [rectPolygon(20, 0, 10, 10)], wall);
    const r = eraseArea(map, strokeToGeometry([{ x: -5, y: 5 }, { x: 40, y: 5 }], 2));
    expect(r.changed).toHaveLength(2);
    const r2 = eraseArea(map, [rectPolygon(-1, -1, 12, 12)]);
    expect(r2.removed).toHaveLength(1);
    expect(map.shapes).toHaveLength(1);
    // locked layers are protected
    map.layers.find((l) => l.kind === 'terrain')!.locked = true;
    expect(eraseArea(map, [rectPolygon(0, 0, 100, 100)]).removed).toHaveLength(0);
  });

  it('fills enclosed empty regions and recategorizes existing areas', () => {
    const { project, map } = setup();
    // a ring of wall around (30..70)
    paintArea(project, map, [{ outer: rectPolygon(30, 30, 40, 40).outer, holes: [rectPolygon(35, 35, 30, 30).outer.slice().reverse()] }], wall);
    const inside = emptyRegionAt(map, { x: 50, y: 50 })!;
    expect(geometryArea([inside])).toBeCloseTo(900, 3);
    const r = fillAt(project, map, { x: 50, y: 50 }, walk);
    expect(r.created?.kind).toBe('shape');
    // fill on an existing area changes its category
    const r2 = fillAt(project, map, { x: 31, y: 31 }, { kind: 'category', categoryId: 'cat_water' });
    expect(r2.recategorized).toBeTruthy();
    expect(map.shapes.find((s) => s.id === r2.recategorized!.id)!.categoryId).toBe('cat_water');
  });

  it('creates zones for zone targets and zone categories', () => {
    const { project, map } = setup();
    const z = paintArea(project, map, [rectPolygon(0, 0, 10, 10)], { kind: 'zone', zoneType: 'healing' });
    expect(z.created?.kind).toBe('zone');
    expect(map.zones[0].properties.healPerSecond).toBeDefined();
    const g = paintArea(project, map, [rectPolygon(20, 0, 10, 10)], { kind: 'category', categoryId: 'cat_grove' });
    expect(g.created?.kind).toBe('zone');
    expect(map.zones[1].properties.providesGround).toBe(true);
  });
});

describe('selection and transforms', () => {
  it('hit tests by priority and transforms elements', () => {
    const { project, map } = setup();
    paintArea(project, map, [rectPolygon(0, 0, 40, 40)], walk);
    const e = placeEntity(project, map, 'turret', { x: 20, y: 20 }, { team: 'blue' });
    expect(hitTest(map, { x: 20.5, y: 20 }, 0.1)).toEqual({ kind: 'entity', id: e.id });
    expect(hitTest(map, { x: 5, y: 5 }, 0.1)?.kind).toBe('shape');
    expect(hitTest(map, { x: 80, y: 80 }, 0.1)).toBeUndefined();
    const shape = { kind: 'shape' as const, id: map.shapes[0].id };
    applyTransform(map, [shape, { kind: 'entity', id: e.id }], { kind: 'translate', dx: 10, dy: 5 });
    expect(map.entities[0].position).toEqual({ x: 30, y: 25 });
    expect(geometryBounds(map.shapes[0].geometry)).toMatchObject({ minX: 10, minY: 5, maxX: 50, maxY: 45 });
    applyTransform(map, [shape], { kind: 'scale', anchor: { x: 10, y: 5 }, sx: 0.5, sy: 2 });
    expect(geometryArea(map.shapes[0].geometry)).toBeCloseTo(1600, 3);
    applyTransform(map, [{ kind: 'entity', id: e.id }], { kind: 'rotate', center: { x: 0, y: 0 }, degrees: 90 });
    expect(map.entities[0].rotation).toBe(90);
    expect(map.entities[0].position.x).toBeCloseTo(-25, 9);
    const dup = duplicateElements(map, [{ kind: 'entity', id: e.id }], { x: 1, y: 1 });
    expect(map.entities).toHaveLength(2);
    deleteElements(map, dup);
    expect(map.entities).toHaveLength(1);
  });
});

describe('symmetry guidance', () => {
  it('guided placement shows a ghost that changes nothing until accepted', () => {
    const { project, map } = setup('guided');
    const e = placeEntity(project, map, 'turret', { x: 20, y: 30 }, { team: 'blue' });
    const before = JSON.stringify(map);
    const { mode, ghost } = elementSymmetry(map, { kind: 'entity', id: e.id });
    expect(mode).toBe('guided');
    expect(JSON.stringify(map)).toBe(before); // guidance never modifies committed geometry
    expect(ghost?.kind).toBe('element');
    const ref = acceptGhost(project, map, ghost!)!;
    const c = map.entities.find((x) => x.id === ref.id)!;
    expect(c.position).toEqual({ x: 80, y: 70 });
    expect(c.team).toBe('red');
    expect(c.rotation).toBe(180);
    expect(map.entities[0].symmetry?.role).toBe('source');
    expect(reviewSymmetry(map).deviations).toHaveLength(0);
  });

  it('can place the counterpart elsewhere and reports the deviation', () => {
    const { project, map } = setup('guided');
    const e = placeEntity(project, map, 'monster', { x: 20, y: 30 });
    const { ghost } = elementSymmetry(map, { kind: 'entity', id: e.id });
    const ref = acceptGhost(project, map, ghost!, { at: { x: 75, y: 70 } })!;
    expect(map.entities.find((x) => x.id === ref.id)!.symmetry?.deviated).toBe(true);
    const review = reviewSymmetry(map);
    expect(review.deviations).toHaveLength(1);
    expect(review.deviations[0].amount).toBeCloseTo(5, 6);
  });

  it('automatic mode keeps counterparts in sync and respects deviations', () => {
    const { project, map } = setup('automatic');
    const e = placeEntity(project, map, 'turret', { x: 20, y: 30 }, { team: 'blue' });
    const { mode, ghost } = elementSymmetry(map, { kind: 'entity', id: e.id });
    expect(mode).toBe('automatic');
    const c = acceptGhost(project, map, ghost!)!;
    applyTransform(map, [{ kind: 'entity', id: e.id }], { kind: 'translate', dx: 5, dy: 0 });
    afterModify(map, [{ kind: 'entity', id: e.id }]);
    expect(map.entities.find((x) => x.id === c.id)!.position).toEqual({ x: 75, y: 70 });
    // moving the counterpart itself marks it deviated; the source no longer drags it along
    applyTransform(map, [c], { kind: 'translate', dx: 0, dy: 3 });
    afterModify(map, [c]);
    applyTransform(map, [{ kind: 'entity', id: e.id }], { kind: 'translate', dx: 1, dy: 0 });
    afterModify(map, [{ kind: 'entity', id: e.id }]);
    expect(map.entities.find((x) => x.id === c.id)!.position).toEqual({ x: 75, y: 73 });
  });

  it('guided edits of a linked source offer a resync ghost', () => {
    const { project, map } = setup('guided');
    const e = placeEntity(project, map, 'turret', { x: 20, y: 30 }, { team: 'blue' });
    const c = acceptGhost(project, map, elementSymmetry(map, { kind: 'entity', id: e.id }).ghost!)!;
    applyTransform(map, [{ kind: 'entity', id: e.id }], { kind: 'translate', dx: 2, dy: 0 });
    const { ghosts } = afterModify(map, [{ kind: 'entity', id: e.id }]);
    expect(ghosts).toHaveLength(1);
    expect(map.entities.find((x) => x.id === c.id)!.position).toEqual({ x: 80, y: 70 });
    acceptGhost(project, map, ghosts[0]);
    expect(map.entities.find((x) => x.id === c.id)!.position).toEqual({ x: 78, y: 70 });
  });

  it('mirrors paint and erase operations and paths', () => {
    const { project, map } = setup('guided');
    const stroke = strokeToGeometry([{ x: 10, y: 10 }, { x: 30, y: 10 }], 4);
    paintArea(project, map, stroke, walk, { merge: true });
    const { ghost } = paintSymmetry(project, map, stroke, walk);
    acceptGhost(project, map, ghost!);
    expect(map.shapes).toHaveLength(2);
    expect(geometryBounds(map.shapes[1].geometry).maxX).toBeCloseTo(92, 1);
    const er = eraseSymmetry(map, [rectPolygon(15, 0, 2, 20)], {});
    expect(er.ghost?.kind).toBe('erase');
    // self-symmetric operations need no ghost
    expect(paintSymmetry(project, map, [rectPolygon(45, 45, 10, 10)], walk).ghost).toBeUndefined();
    const path = createPath(map, [{ x: 10, y: 90 }, { x: 50, y: 50 }], { team: 'blue' });
    const pg = elementSymmetry(map, { kind: 'path', id: path.id }).ghost!;
    const pref = acceptGhost(project, map, pg)!;
    expect(map.paths.find((p) => p.id === pref.id)!.points).toEqual([{ x: 90, y: 10 }, { x: 50, y: 50 }]);
  });

  it('off mode gives no guidance', () => {
    const { project, map } = setup('off');
    const e = placeEntity(project, map, 'turret', { x: 20, y: 30 });
    expect(elementSymmetry(map, { kind: 'entity', id: e.id }).ghost).toBeUndefined();
  });
});
