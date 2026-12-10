import { describe, expect, it } from 'vitest';
import {
  createMap,
  entityCounterpart,
  geometryArea,
  intersectGeometry,
  rectPolygon,
  resyncCounterpart,
  reviewSymmetry,
  suggestCounterpart,
  transformGeometry,
  transformPoint,
  transformRotation,
  linkSource,
  type EntityInstance,
} from '../src/index.js';

const O = { x: 60, y: 60 };

describe('symmetry math', () => {
  it('computes exact 180-degree rotation, mirrors and is an involution', () => {
    expect(transformPoint({ x: 10, y: 20 }, 'rotate-180', O)).toEqual({ x: 110, y: 100 });
    expect(transformPoint({ x: 10, y: 20 }, 'mirror-x', O)).toEqual({ x: 110, y: 20 });
    expect(transformPoint({ x: 10, y: 20 }, 'mirror-y', O)).toEqual({ x: 10, y: 100 });
    for (const t of ['rotate-180', 'mirror-x', 'mirror-y'] as const) {
      const p = { x: 12.345, y: 98.7 };
      expect(transformPoint(transformPoint(p, t, O), t, O)).toEqual(p);
      for (const r of [0, 33, 90, 271.5]) expect(transformRotation(transformRotation(r, t), t)).toBeCloseTo(r, 9);
    }
  });

  it('transforms facing directions correctly', () => {
    expect(transformRotation(0, 'rotate-180')).toBe(180); // facing north -> facing south
    expect(transformRotation(90, 'mirror-x')).toBe(270); // facing east -> facing west
    expect(transformRotation(0, 'mirror-y')).toBe(180);
    expect(transformRotation(90, 'mirror-y')).toBe(90); // east stays east when flipping vertically
  });

  it('keeps polygon area and orientation when mirroring', () => {
    const g = [rectPolygon(10, 10, 20, 5)];
    for (const t of ['rotate-180', 'mirror-x', 'mirror-y'] as const) {
      const m = transformGeometry(g, t, O);
      expect(geometryArea(m)).toBeCloseTo(100, 9);
      const back = transformGeometry(m, t, O);
      expect(geometryArea(intersectGeometry(back, g))).toBeCloseTo(100, 6);
    }
  });
});

describe('guided symmetry', () => {
  function setup() {
    const map = createMap('m', 120, 120);
    map.symmetry.mode = 'guided';
    map.symmetry.teamMap = { blue: 'red', red: 'blue' };
    const turret: EntityInstance = {
      id: 'ent_a',
      typeId: 'turret',
      name: 'Blue turret',
      layerId: map.layers[4].id,
      position: { x: 20, y: 100 },
      rotation: 45,
      scale: 1,
      team: 'blue',
      overrides: {},
      source: 'placed',
    };
    return { map, turret };
  }

  it('suggests a ghost counterpart without modifying the map', () => {
    const { map, turret } = setup();
    map.entities.push(turret);
    const before = JSON.stringify(map);
    const s = suggestCounterpart(map, { kind: 'entity', item: turret });
    expect(JSON.stringify(map)).toBe(before);
    expect(s?.kind).toBe('entity');
    const ghost = s!.item as EntityInstance;
    expect(ghost.position).toEqual({ x: 100, y: 20 });
    expect(ghost.rotation).toBe(225);
    expect(ghost.team).toBe('red');
    expect(ghost.name).toBe('Red turret');
  });

  it('does not suggest a counterpart for elements on the symmetry center', () => {
    const { map, turret } = setup();
    expect(suggestCounterpart(map, { kind: 'entity', item: { ...turret, position: { x: 60, y: 60 } } })).toBeUndefined();
  });

  it('reviews deviations of independently placed counterparts and unpaired elements', () => {
    const { map, turret } = setup();
    const src = linkSource(turret, 'sym_1', 'rotate-180');
    const cp = entityCounterpart(src, map.symmetry, 'sym_1');
    map.entities.push(src, { ...cp, position: { x: 103, y: 24 }, symmetry: { ...cp.symmetry!, deviated: true } });
    map.entities.push({ ...turret, id: 'ent_lonely', position: { x: 30, y: 30 } });
    const r = reviewSymmetry(map);
    expect(r.deviations).toHaveLength(1);
    expect(r.deviations[0].amount).toBeCloseTo(5, 6);
    expect(r.unpaired.map((u) => u.id)).toEqual(['ent_lonely']);
  });

  it('automatic mode re-syncs counterparts when the source moves, except deviated ones', () => {
    const { map, turret } = setup();
    map.symmetry.mode = 'automatic';
    const src = linkSource(turret, 'sym_1', 'rotate-180');
    const cp = entityCounterpart(src, map.symmetry, 'sym_1');
    map.entities.push(src, cp);
    map.entities[0] = { ...map.entities[0], position: { x: 25, y: 90 } };
    const next = resyncCounterpart(map, src.id);
    expect(next.entities[1].position).toEqual({ x: 95, y: 30 });
    expect(next.entities[1].id).toBe(cp.id);
  });
});
