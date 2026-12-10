/**
 * Deterministic map symmetry: horizontal / vertical mirroring and 180-degree rotation around a
 * configurable origin. Pure math, never AI. Guidance (ghost suggestions) is computed here but
 * never modifies committed geometry; only explicit developer actions create counterparts.
 */
import { createId } from './ids.js';
import { distance, geometriesEqual, mapGeometry, normalizePolygon } from './geometry.js';
import type {
  EntityInstance,
  GameMap,
  MapPath,
  MapShape,
  MapZone,
  PolygonGeom,
  SymmetryMode,
  SymmetrySettings,
  SymmetryType,
  Vec2,
} from './schema.js';

/** Round to 1e-9 m so that applying a transform twice returns exactly the original coordinates. */
const clean = (v: number) => Math.round(v * 1e9) / 1e9;

export function transformPoint(p: Vec2, type: SymmetryType, origin: Vec2): Vec2 {
  switch (type) {
    case 'mirror-x':
      return { x: clean(2 * origin.x - p.x), y: p.y };
    case 'mirror-y':
      return { x: p.x, y: clean(2 * origin.y - p.y) };
    case 'rotate-180':
      return { x: clean(2 * origin.x - p.x), y: clean(2 * origin.y - p.y) };
  }
}

/** Rotation in degrees clockwise, 0 = facing north (negative y). */
export function transformRotation(deg: number, type: SymmetryType): number {
  let r: number;
  switch (type) {
    case 'mirror-x':
      r = -deg;
      break;
    case 'mirror-y':
      r = 180 - deg;
      break;
    case 'rotate-180':
      r = deg + 180;
      break;
  }
  r %= 360;
  if (r < 0) r += 360;
  // avoid -0 / floating noise
  return Math.round(r * 1e6) / 1e6;
}

export function transformGeometry(geoms: PolygonGeom[], type: SymmetryType, origin: Vec2): PolygonGeom[] {
  return mapGeometry(geoms, (p) => transformPoint(p, type, origin)).map(normalizePolygon);
}

export function modeFor(settings: SymmetrySettings, key: string, fallbackKey?: string): SymmetryMode {
  return settings.overrides[key] ?? (fallbackKey ? settings.overrides[fallbackKey] : undefined) ?? settings.mode;
}

export function shapeMode(map: GameMap, shape: Pick<MapShape, 'categoryId'>): SymmetryMode {
  return modeFor(map.symmetry, shape.categoryId, 'shape');
}

export function entityMode(map: GameMap, entity: Pick<EntityInstance, 'typeId'>): SymmetryMode {
  return modeFor(map.symmetry, `type:${entity.typeId}`, 'entity');
}

export function isPointSelfSymmetric(p: Vec2, s: SymmetrySettings): boolean {
  return distance(p, transformPoint(p, s.type, s.origin)) <= s.tolerance;
}

export function isGeometrySelfSymmetric(g: PolygonGeom[], s: SymmetrySettings): boolean {
  return geometriesEqual(g, transformGeometry(g, s.type, s.origin), 0.002);
}

/** Proposed counterpart of an entity (not yet part of the map). */
export function entityCounterpart(entity: EntityInstance, s: SymmetrySettings, groupId?: string): EntityInstance {
  const gid = groupId ?? entity.symmetry?.groupId ?? createId('sym');
  return {
    ...entity,
    id: createId('ent'),
    position: transformPoint(entity.position, s.type, s.origin),
    rotation: transformRotation(entity.rotation, s.type),
    team: entity.team ? (s.teamMap[entity.team] ?? entity.team) : entity.team,
    templateId: entity.templateId ? (s.templateMap[entity.templateId] ?? entity.templateId) : entity.templateId,
    name: entity.name ? counterpartName(entity.name, s) : entity.name,
    overrides: mapTeamValues({ ...entity.overrides }, s),
    source: 'symmetry',
    symmetry: { groupId: gid, role: 'counterpart', transform: s.type },
  };
}

function mapTeamValues<T extends Record<string, unknown>>(bag: T, s: SymmetrySettings): T {
  const out = { ...bag } as Record<string, unknown>;
  for (const k of ['team', 'protectedTeam', 'allowedTeam']) {
    const v = out[k];
    if (typeof v === 'string' && s.teamMap[v]) out[k] = s.teamMap[v];
  }
  return out as T;
}

function counterpartName(name: string, s: SymmetrySettings): string {
  let out = name;
  for (const [from, to] of Object.entries(s.teamMap)) {
    const re = new RegExp(`\\b${from}\\b`, 'i');
    if (re.test(out)) {
      out = out.replace(re, (m) => (m[0] === m[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to));
      return out;
    }
  }
  return `${name} (mirror)`;
}

export function shapeCounterpart(shape: MapShape, s: SymmetrySettings, groupId?: string): MapShape {
  const gid = groupId ?? shape.symmetry?.groupId ?? createId('sym');
  return {
    ...shape,
    id: createId('shp'),
    geometry: transformGeometry(shape.geometry, s.type, s.origin),
    source: 'symmetry',
    symmetry: { groupId: gid, role: 'counterpart', transform: s.type },
  };
}

export function pathCounterpart(path: MapPath, s: SymmetrySettings, groupId?: string): MapPath {
  const gid = groupId ?? path.symmetry?.groupId ?? createId('sym');
  return {
    ...path,
    id: createId('pth'),
    name: counterpartName(path.name, s),
    team: path.team ? (s.teamMap[path.team] ?? path.team) : path.team,
    points: path.points.map((p) => transformPoint(p, s.type, s.origin)),
    symmetry: { groupId: gid, role: 'counterpart', transform: s.type },
  };
}

export function zoneCounterpart(zone: MapZone, s: SymmetrySettings, groupId?: string): MapZone {
  const gid = groupId ?? zone.symmetry?.groupId ?? createId('sym');
  return {
    ...zone,
    id: createId('zon'),
    name: counterpartName(zone.name, s),
    geometry: transformGeometry(zone.geometry, s.type, s.origin),
    properties: mapTeamValues({ ...zone.properties }, s),
    symmetry: { groupId: gid, role: 'counterpart', transform: s.type },
  };
}

export type SymmetricElement =
  | { kind: 'entity'; item: EntityInstance }
  | { kind: 'shape'; item: MapShape }
  | { kind: 'path'; item: MapPath }
  | { kind: 'zone'; item: MapZone };

/**
 * Compute the ghost suggestion for an element that was just placed or drawn.
 * Returns undefined when symmetry is off for it or when the element is its own mirror image.
 */
export function suggestCounterpart(map: GameMap, el: SymmetricElement): SymmetricElement | undefined {
  const s = map.symmetry;
  const mode =
    el.kind === 'entity' ? entityMode(map, el.item) : el.kind === 'shape' ? shapeMode(map, el.item) : modeFor(s, el.kind);
  if (mode === 'off') return undefined;
  const gid = createId('sym');
  switch (el.kind) {
    case 'entity':
      if (isPointSelfSymmetric(el.item.position, s)) return undefined;
      return { kind: 'entity', item: entityCounterpart(el.item, s, gid) };
    case 'shape':
      if (isGeometrySelfSymmetric(el.item.geometry, s)) return undefined;
      return { kind: 'shape', item: shapeCounterpart(el.item, s, gid) };
    case 'path':
      return { kind: 'path', item: pathCounterpart(el.item, s, gid) };
    case 'zone':
      if (isGeometrySelfSymmetric(el.item.geometry, s)) return undefined;
      return { kind: 'zone', item: zoneCounterpart(el.item, s, gid) };
  }
}

export function elementMode(map: GameMap, el: SymmetricElement): SymmetryMode {
  const s = map.symmetry;
  return el.kind === 'entity' ? entityMode(map, el.item) : el.kind === 'shape' ? shapeMode(map, el.item) : modeFor(s, el.kind);
}

/** Mark a source element as linked to the given counterpart group. */
export function linkSource<T extends { symmetry?: EntityInstance['symmetry'] }>(item: T, groupId: string, type: SymmetryType): T {
  return { ...item, symmetry: { groupId, role: 'source', transform: type } };
}

export interface SymmetryDeviation {
  groupId: string;
  kind: 'entity' | 'shape' | 'path' | 'zone';
  sourceId: string;
  counterpartId: string;
  /** Meters between actual and ideal placement (entities/paths) or mismatch ratio (areas). */
  amount: number;
  description: string;
}

export interface SymmetryReview {
  deviations: SymmetryDeviation[];
  /** Elements without a counterpart that are not their own mirror image. */
  unpaired: { kind: 'entity' | 'shape' | 'path' | 'zone'; id: string; name: string }[];
}

/** Review the map against the configured symmetry. Read-only. */
export function reviewSymmetry(map: GameMap): SymmetryReview {
  const s = map.symmetry;
  const deviations: SymmetryDeviation[] = [];
  const unpaired: SymmetryReview['unpaired'] = [];
  const groups = new Map<string, { kind: SymmetryDeviation['kind']; source?: unknown; counterpart?: unknown }>();
  const visit = (kind: SymmetryDeviation['kind'], item: { id: string; symmetry?: EntityInstance['symmetry'] }) => {
    if (!item.symmetry) return false;
    const g = groups.get(item.symmetry.groupId) ?? { kind };
    if (item.symmetry.role === 'source') g.source = item;
    else g.counterpart = item;
    groups.set(item.symmetry.groupId, g);
    return true;
  };
  for (const e of map.entities) {
    if (!visit('entity', e) && entityMode(map, e) !== 'off' && !isPointSelfSymmetric(e.position, s)) {
      unpaired.push({ kind: 'entity', id: e.id, name: e.name ?? e.typeId });
    }
  }
  for (const sh of map.shapes) {
    if (!visit('shape', sh) && shapeMode(map, sh) !== 'off' && !isGeometrySelfSymmetric(sh.geometry, s)) {
      unpaired.push({ kind: 'shape', id: sh.id, name: sh.name ?? sh.categoryId });
    }
  }
  for (const p of map.paths) if (!visit('path', p) && modeFor(s, 'path') !== 'off') unpaired.push({ kind: 'path', id: p.id, name: p.name });
  for (const z of map.zones) {
    if (!visit('zone', z) && modeFor(s, 'zone') !== 'off' && !isGeometrySelfSymmetric(z.geometry, s)) {
      unpaired.push({ kind: 'zone', id: z.id, name: z.name });
    }
  }
  for (const [groupId, g] of groups) {
    if (!g.source || !g.counterpart) continue;
    if (g.kind === 'entity') {
      const a = g.source as EntityInstance;
      const b = g.counterpart as EntityInstance;
      const ideal = transformPoint(a.position, s.type, s.origin);
      const d = distance(ideal, b.position);
      if (d > s.tolerance) {
        deviations.push({
          groupId,
          kind: 'entity',
          sourceId: a.id,
          counterpartId: b.id,
          amount: d,
          description: `${b.name ?? b.typeId} is ${d.toFixed(2)} m from the exact mirror position of ${a.name ?? a.typeId}.`,
        });
      }
    } else if (g.kind === 'path') {
      const a = g.source as MapPath;
      const b = g.counterpart as MapPath;
      const ideal = a.points.map((p) => transformPoint(p, s.type, s.origin));
      let d = 0;
      if (ideal.length !== b.points.length) d = Infinity;
      else ideal.forEach((p, i) => (d = Math.max(d, distance(p, b.points[i]))));
      if (d > s.tolerance) {
        deviations.push({
          groupId,
          kind: 'path',
          sourceId: a.id,
          counterpartId: b.id,
          amount: d,
          description: Number.isFinite(d)
            ? `${b.name} differs from the mirror of ${a.name} by up to ${d.toFixed(2)} m.`
            : `${b.name} has a different number of points than ${a.name}.`,
        });
      }
    } else {
      const a = g.source as MapShape | MapZone;
      const b = g.counterpart as MapShape | MapZone;
      const ideal = transformGeometry(a.geometry, s.type, s.origin);
      if (!geometriesEqual(ideal, b.geometry, 0.01)) {
        deviations.push({
          groupId,
          kind: g.kind,
          sourceId: a.id,
          counterpartId: b.id,
          amount: 1,
          description: `${'name' in b && b.name ? b.name : 'A shape'} no longer matches the mirror image of its source.`,
        });
      }
    }
  }
  return { deviations, unpaired };
}

/** Axis or center used to draw symmetry guides. */
export function symmetryGuide(map: GameMap): { kind: 'line'; a: Vec2; b: Vec2 } | { kind: 'point'; p: Vec2 } {
  const s = map.symmetry;
  if (s.type === 'mirror-x') return { kind: 'line', a: { x: s.origin.x, y: 0 }, b: { x: s.origin.x, y: map.height } };
  if (s.type === 'mirror-y') return { kind: 'line', a: { x: 0, y: s.origin.y }, b: { x: map.width, y: s.origin.y } };
  return { kind: 'point', p: s.origin };
}

/** Recompute a linked counterpart from its source (used by automatic mode when the source changes). */
export function resyncCounterpart(map: GameMap, sourceId: string): GameMap {
  const s = map.symmetry;
  const ent = map.entities.find((e) => e.id === sourceId);
  if (ent?.symmetry?.role === 'source') {
    const gid = ent.symmetry.groupId;
    return {
      ...map,
      entities: map.entities.map((e) =>
        e.symmetry?.groupId === gid && e.symmetry.role === 'counterpart' && !e.symmetry.deviated
          ? { ...entityCounterpart(ent, s, gid), id: e.id, name: e.name, overrides: e.overrides, templateId: e.templateId, team: e.team }
          : e,
      ),
    };
  }
  const shape = map.shapes.find((x) => x.id === sourceId);
  if (shape?.symmetry?.role === 'source') {
    const gid = shape.symmetry.groupId;
    return {
      ...map,
      shapes: map.shapes.map((x) =>
        x.symmetry?.groupId === gid && x.symmetry.role === 'counterpart' && !x.symmetry.deviated ? { ...x, geometry: transformGeometry(shape.geometry, s.type, s.origin), categoryId: shape.categoryId } : x,
      ),
    };
  }
  const path = map.paths.find((x) => x.id === sourceId);
  if (path?.symmetry?.role === 'source') {
    const gid = path.symmetry.groupId;
    return {
      ...map,
      paths: map.paths.map((x) =>
        x.symmetry?.groupId === gid && x.symmetry.role === 'counterpart' && !x.symmetry.deviated ? { ...x, points: path.points.map((p) => transformPoint(p, s.type, s.origin)) } : x,
      ),
    };
  }
  const zone = map.zones.find((x) => x.id === sourceId);
  if (zone?.symmetry?.role === 'source') {
    const gid = zone.symmetry.groupId;
    return {
      ...map,
      zones: map.zones.map((x) =>
        x.symmetry?.groupId === gid && x.symmetry.role === 'counterpart' && !x.symmetry.deviated ? { ...x, geometry: transformGeometry(zone.geometry, s.type, s.origin) } : x,
      ),
    };
  }
  return map;
}
