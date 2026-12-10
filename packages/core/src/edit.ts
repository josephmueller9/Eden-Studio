/**
 * Map editing operations shared by the Studio UI and tests.
 *
 * All functions mutate the given project/map in place, so they can be used inside an Immer
 * recipe (one undo step) or on plain objects in tests. Nothing here involves randomness beyond
 * id creation, and symmetry is pure geometry (see symmetry.ts).
 *
 * Symmetry guidance in "guided" mode is represented by SymmetryGhost values that live outside the
 * project document: a ghost never modifies committed geometry until the developer accepts it.
 */
import type {
  EdenProject,
  EntityInstance,
  GameMap,
  LayerKind,
  MapPath,
  MapShape,
  MapZone,
  PolygonGeom,
  PropertyBag,
  SymmetryMode,
  Vec2,
} from './schema.js';
import { createId } from './ids.js';
import { defaultRegistry, type Registry } from './registry.js';
import {
  differenceGeometry,
  distance,
  distanceToSegment,
  geometryArea,
  geometryBounds,
  intersectGeometry,
  mapGeometry,
  pointInGeometry,
  pointsBounds,
  rectPolygon,
  rotatePoint,
  unionGeometry,
  type Bounds,
} from './geometry.js';
import {
  elementMode,
  isGeometrySelfSymmetric,
  linkSource,
  modeFor,
  resyncCounterpart,
  shapeMode,
  suggestCounterpart,
  transformGeometry,
  type SymmetricElement,
} from './symmetry.js';

export type ElementKind = 'entity' | 'shape' | 'zone' | 'path';

export interface ElementRef {
  kind: ElementKind;
  id: string;
}

export type DrawTarget = { kind: 'category'; categoryId: string } | { kind: 'zone'; zoneType: string };

const AREA_EPS = 1e-4;

// ------------------------------------------------------------------ layers

export function layerById(map: GameMap, id: string | undefined) {
  return id ? map.layers.find((l) => l.id === id) : undefined;
}

export function isLayerEditable(map: GameMap, layerId: string): boolean {
  const l = layerById(map, layerId);
  return !!l && l.visible && !l.locked;
}

export function isLayerVisible(map: GameMap, layerId: string): boolean {
  const l = layerById(map, layerId);
  return !l || l.visible;
}

/** The layer new elements of a kind go to: the preferred layer when it fits, else the first of that kind. */
export function layerForKind(map: GameMap, kind: LayerKind, preferredId?: string): string {
  const pref = layerById(map, preferredId);
  if (pref && !pref.locked && (pref.kind === kind || pref.kind === 'custom')) return pref.id;
  const match = map.layers.find((l) => l.kind === kind && !l.locked) ?? map.layers.find((l) => l.kind === kind);
  if (match) return match.id;
  const layer = { id: createId('lyr'), name: kind[0].toUpperCase() + kind.slice(1), kind, visible: true, locked: false, opacity: 1 };
  map.layers.push(layer);
  return layer.id;
}

// ------------------------------------------------------------------ element access

export type AnyElement = EntityInstance | MapShape | MapZone | MapPath;

export function getElement(map: GameMap, ref: ElementRef): AnyElement | undefined {
  switch (ref.kind) {
    case 'entity':
      return map.entities.find((e) => e.id === ref.id);
    case 'shape':
      return map.shapes.find((e) => e.id === ref.id);
    case 'zone':
      return map.zones.find((e) => e.id === ref.id);
    case 'path':
      return map.paths.find((e) => e.id === ref.id);
  }
}

export function toSymmetric(map: GameMap, ref: ElementRef): SymmetricElement | undefined {
  const item = getElement(map, ref);
  if (!item) return undefined;
  return { kind: ref.kind, item } as SymmetricElement;
}

export function elementBounds(map: GameMap, ref: ElementRef, registry: Registry = defaultRegistry): Bounds | undefined {
  const el = getElement(map, ref);
  if (!el) return undefined;
  if (ref.kind === 'entity') {
    const e = el as EntityInstance;
    const r = (registry.entityType(e.typeId)?.radius ?? 1) * e.scale;
    return { minX: e.position.x - r, minY: e.position.y - r, maxX: e.position.x + r, maxY: e.position.y + r };
  }
  if (ref.kind === 'path') return pointsBounds((el as MapPath).points);
  return geometryBounds((el as MapShape).geometry);
}

export function selectionBounds(map: GameMap, refs: ElementRef[], registry: Registry = defaultRegistry): Bounds | undefined {
  let out: Bounds | undefined;
  for (const r of refs) {
    const b = elementBounds(map, r, registry);
    if (!b) continue;
    out = out
      ? { minX: Math.min(out.minX, b.minX), minY: Math.min(out.minY, b.minY), maxX: Math.max(out.maxX, b.maxX), maxY: Math.max(out.maxY, b.maxY) }
      : { ...b };
  }
  return out;
}

function elementLayer(el: AnyElement): string {
  return el.layerId;
}

// ------------------------------------------------------------------ hit testing

/**
 * The topmost element at a point. Entities win over paths, paths over zones, zones over areas.
 * `tolerance` is in meters (convert from pixels at the current zoom).
 */
export function hitTest(map: GameMap, p: Vec2, tolerance: number, registry: Registry = defaultRegistry, opts: { editableOnly?: boolean } = {}): ElementRef | undefined {
  const ok = (layerId: string) => (opts.editableOnly ? isLayerEditable(map, layerId) : isLayerVisible(map, layerId));
  const layerIndex = (id: string) => map.layers.findIndex((l) => l.id === id);
  for (let i = map.entities.length - 1; i >= 0; i--) {
    const e = map.entities[i];
    if (!ok(e.layerId)) continue;
    const r = Math.max((registry.entityType(e.typeId)?.radius ?? 1) * e.scale, tolerance);
    if (distance(p, e.position) <= r) return { kind: 'entity', id: e.id };
  }
  for (let i = map.paths.length - 1; i >= 0; i--) {
    const path = map.paths[i];
    if (!ok(path.layerId)) continue;
    const pts = path.loop ? [...path.points, path.points[0]] : path.points;
    for (let j = 0; j < pts.length - 1; j++) if (distanceToSegment(p, pts[j], pts[j + 1]) <= tolerance) return { kind: 'path', id: path.id };
    if (pts.length === 1 && distance(p, pts[0]) <= tolerance) return { kind: 'path', id: path.id };
  }
  for (let i = map.zones.length - 1; i >= 0; i--) {
    const z = map.zones[i];
    if (ok(z.layerId) && pointInGeometry(p, z.geometry)) return { kind: 'zone', id: z.id };
  }
  const shapes = map.shapes
    .map((s, i) => ({ s, i, li: layerIndex(s.layerId) }))
    .sort((a, b) => b.li - a.li || b.i - a.i);
  for (const { s } of shapes) if (ok(s.layerId) && pointInGeometry(p, s.geometry)) return { kind: 'shape', id: s.id };
  return undefined;
}

/** Elements whose bounds lie fully inside a rectangle (marquee selection). */
export function elementsInRect(map: GameMap, rect: Bounds, registry: Registry = defaultRegistry): ElementRef[] {
  const out: ElementRef[] = [];
  const inside = (b: Bounds | undefined) => !!b && b.minX >= rect.minX && b.maxX <= rect.maxX && b.minY >= rect.minY && b.maxY <= rect.maxY;
  const check = (kind: ElementKind, items: AnyElement[]) => {
    for (const it of items) if (isLayerVisible(map, it.layerId) && inside(elementBounds(map, { kind, id: it.id }, registry))) out.push({ kind, id: it.id });
  };
  check('entity', map.entities);
  check('path', map.paths);
  check('zone', map.zones);
  check('shape', map.shapes);
  return out;
}

// ------------------------------------------------------------------ painting

export interface PaintOptions {
  /** Remove the painted area from other area categories on the same layer. */
  paintOver?: boolean;
  /** Merge into an overlapping element of the same category / zone type instead of creating a new one. */
  merge?: boolean;
  layerId?: string;
  name?: string;
  source?: MapShape['source'];
  registry?: Registry;
}

export interface PaintResult {
  created?: ElementRef;
  merged?: ElementRef;
  changed: string[];
  removed: string[];
}

function mapBounds(map: GameMap): PolygonGeom[] {
  return [rectPolygon(0, 0, map.width, map.height)];
}

function countName(base: string, existing: string[]): string {
  let n = 1;
  while (existing.includes(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

function zoneDefaults(zoneType: string, registry: Registry): PropertyBag {
  const out: PropertyBag = {};
  for (const p of registry.zoneType(zoneType)?.properties ?? []) out[p.key] = p.default;
  return out;
}

/** What drawing with a target creates: an area shape of a category, or a gameplay zone. */
export function resolveDrawTarget(project: EdenProject, target: DrawTarget):
  | { kind: 'shape'; categoryId: string }
  | { kind: 'zone'; zoneType: string; providesGround: boolean; categoryId?: string; label: string } {
  if (target.kind === 'zone') {
    return { kind: 'zone', zoneType: target.zoneType, providesGround: false, label: defaultRegistry.zoneType(target.zoneType)?.label ?? 'Zone' };
  }
  const cat = project.categories.find((c) => c.id === target.categoryId);
  if (cat && cat.kind === 'area' && cat.surface === 'zone') {
    return { kind: 'zone', zoneType: cat.zoneType ?? 'custom', providesGround: true, categoryId: cat.id, label: cat.name };
  }
  return { kind: 'shape', categoryId: target.categoryId };
}

export function createZone(
  project: EdenProject,
  map: GameMap,
  geometry: PolygonGeom[],
  zoneType: string,
  opts: { layerId?: string; name?: string; providesGround?: boolean; categoryId?: string; registry?: Registry } = {},
): MapZone {
  const registry = opts.registry ?? defaultRegistry;
  const label = opts.name ?? project.categories.find((c) => c.id === opts.categoryId)?.name ?? registry.zoneType(zoneType)?.label ?? 'Zone';
  const zone: MapZone = {
    id: createId('zon'),
    name: opts.name ?? countName(label, map.zones.map((z) => z.name)),
    layerId: layerForKind(map, 'zones', opts.layerId),
    zoneType,
    geometry,
    properties: { ...zoneDefaults(zoneType, registry), ...(opts.providesGround ? { providesGround: true } : {}), ...(opts.categoryId ? { categoryId: opts.categoryId } : {}) },
  };
  map.zones.push(zone);
  return zone;
}

/**
 * Paint an area with a category (or a zone type). Used by the brush, the shape tools and fill.
 * The painted geometry is clipped to the map.
 */
export function paintArea(project: EdenProject, map: GameMap, geometry: PolygonGeom[], target: DrawTarget, opts: PaintOptions = {}): PaintResult {
  const result: PaintResult = { changed: [], removed: [] };
  const geom = intersectGeometry(geometry, mapBounds(map));
  if (geometryArea(geom) < AREA_EPS) return result;
  const resolved = resolveDrawTarget(project, target);

  if (resolved.kind === 'zone') {
    if (opts.merge) {
      let best: MapZone | undefined;
      let bestArea = 0;
      for (const z of map.zones) {
        if (z.zoneType !== resolved.zoneType || !isLayerEditable(map, z.layerId)) continue;
        if ((z.properties.categoryId ?? null) !== (resolved.categoryId ?? null)) continue;
        const a = geometryArea(intersectGeometry(z.geometry, geom));
        if (a > bestArea) {
          best = z;
          bestArea = a;
        }
      }
      if (best && bestArea > AREA_EPS) {
        best.geometry = unionGeometry(best.geometry, geom);
        result.merged = { kind: 'zone', id: best.id };
        result.changed.push(best.id);
        return result;
      }
    }
    const zone = createZone(project, map, geom, resolved.zoneType, {
      layerId: opts.layerId,
      name: opts.name,
      providesGround: resolved.providesGround,
      categoryId: resolved.categoryId,
      registry: opts.registry,
    });
    result.created = { kind: 'zone', id: zone.id };
    return result;
  }

  const layerId = layerForKind(map, 'terrain', opts.layerId);
  if (opts.paintOver) {
    for (const s of [...map.shapes]) {
      if (s.layerId !== layerId || s.categoryId === resolved.categoryId) continue;
      const overlap = geometryArea(intersectGeometry(s.geometry, geom));
      if (overlap < AREA_EPS) continue;
      const rest = differenceGeometry(s.geometry, geom);
      if (geometryArea(rest) < AREA_EPS) {
        map.shapes.splice(map.shapes.indexOf(s), 1);
        result.removed.push(s.id);
      } else {
        s.geometry = rest;
        result.changed.push(s.id);
      }
    }
  }
  if (opts.merge) {
    let best: MapShape | undefined;
    let bestArea = 0;
    for (const s of map.shapes) {
      if (s.layerId !== layerId || s.categoryId !== resolved.categoryId) continue;
      const a = geometryArea(intersectGeometry(s.geometry, geom));
      if (a > bestArea) {
        best = s;
        bestArea = a;
      }
    }
    if (best && bestArea > AREA_EPS) {
      best.geometry = unionGeometry(best.geometry, geom);
      result.merged = { kind: 'shape', id: best.id };
      result.changed.push(best.id);
      return result;
    }
  }
  const cat = project.categories.find((c) => c.id === resolved.categoryId);
  const shape: MapShape = {
    id: createId('shp'),
    layerId,
    categoryId: resolved.categoryId,
    name: opts.name ?? countName(cat?.name ?? 'Area', map.shapes.map((s) => s.name ?? '')),
    geometry: geom,
    source: opts.source ?? 'drawn',
  };
  map.shapes.push(shape);
  result.created = { kind: 'shape', id: shape.id };
  return result;
}

export interface EraseOptions {
  /** Only erase this category (and zones created from it). */
  categoryId?: string;
  includeZones?: boolean;
}

/** Erase an area from shapes (and optionally zones) on editable layers. */
export function eraseArea(map: GameMap, geometry: PolygonGeom[], opts: EraseOptions = {}): { changed: string[]; removed: string[] } {
  const changed: string[] = [];
  const removed: string[] = [];
  for (const s of [...map.shapes]) {
    if (!isLayerEditable(map, s.layerId)) continue;
    if (opts.categoryId && s.categoryId !== opts.categoryId) continue;
    if (geometryArea(intersectGeometry(s.geometry, geometry)) < AREA_EPS) continue;
    const rest = differenceGeometry(s.geometry, geometry);
    if (geometryArea(rest) < AREA_EPS) {
      map.shapes.splice(map.shapes.indexOf(s), 1);
      removed.push(s.id);
    } else {
      s.geometry = rest;
      changed.push(s.id);
    }
  }
  if (opts.includeZones) {
    for (const z of [...map.zones]) {
      if (!isLayerEditable(map, z.layerId)) continue;
      if (opts.categoryId && z.properties.categoryId !== opts.categoryId) continue;
      if (geometryArea(intersectGeometry(z.geometry, geometry)) < AREA_EPS) continue;
      const rest = differenceGeometry(z.geometry, geometry);
      if (geometryArea(rest) < AREA_EPS) {
        map.zones.splice(map.zones.indexOf(z), 1);
        removed.push(z.id);
      } else {
        z.geometry = rest;
        changed.push(z.id);
      }
    }
  }
  return { changed, removed };
}

/** The empty (unpainted) region of the map that contains a point, if any. */
export function emptyRegionAt(map: GameMap, p: Vec2): PolygonGeom | undefined {
  if (p.x < 0 || p.y < 0 || p.x > map.width || p.y > map.height) return undefined;
  const occupied = map.shapes.filter((s) => isLayerVisible(map, s.layerId)).flatMap((s) => s.geometry);
  const free = differenceGeometry(mapBounds(map), occupied.length ? unionGeometry(occupied) : []);
  return free.find((poly) => pointInGeometry(p, [poly]));
}

/**
 * Fill: clicking an existing area changes its category; clicking empty space fills the enclosed
 * empty region it belongs to.
 */
export function fillAt(project: EdenProject, map: GameMap, p: Vec2, target: DrawTarget, opts: PaintOptions = {}): PaintResult & { recategorized?: ElementRef } {
  const hit = hitTest(map, p, 0, opts.registry, { editableOnly: true });
  const resolved = resolveDrawTarget(project, target);
  if (hit?.kind === 'shape' && resolved.kind === 'shape') {
    const s = map.shapes.find((x) => x.id === hit.id)!;
    if (s.categoryId !== resolved.categoryId) s.categoryId = resolved.categoryId;
    return { changed: [s.id], removed: [], recategorized: hit };
  }
  const region = emptyRegionAt(map, p);
  if (!region) return { changed: [], removed: [] };
  return paintArea(project, map, [region], target, { ...opts, paintOver: false, merge: false, source: 'fill' });
}

// ------------------------------------------------------------------ entities and paths

export function placeEntity(
  project: EdenProject,
  map: GameMap,
  typeId: string,
  position: Vec2,
  opts: { templateId?: string; team?: string; layerId?: string; rotation?: number; registry?: Registry } = {},
): EntityInstance {
  const registry = opts.registry ?? defaultRegistry;
  const template = opts.templateId ? project.templates.find((t) => t.id === opts.templateId) : undefined;
  const base = template?.name ?? registry.entityType(typeId)?.label ?? typeId;
  const entity: EntityInstance = {
    id: createId('ent'),
    typeId: template?.typeId ?? typeId,
    templateId: template?.id,
    name: countName(base, map.entities.map((e) => e.name ?? '')),
    layerId: layerForKind(map, 'entities', opts.layerId),
    position: { x: position.x, y: position.y },
    rotation: opts.rotation ?? 0,
    scale: 1,
    team: template?.team ?? opts.team,
    overrides: {},
    source: 'placed',
  };
  if (!entity.team) delete entity.team;
  if (!entity.templateId) delete entity.templateId;
  map.entities.push(entity);
  return entity;
}

export function createPath(map: GameMap, points: Vec2[], opts: { name?: string; kind?: MapPath['kind']; team?: string; loop?: boolean; layerId?: string } = {}): MapPath {
  const kind = opts.kind ?? 'lane';
  const label = kind === 'lane' ? 'Lane' : kind === 'patrol' ? 'Patrol route' : 'Path';
  const path: MapPath = {
    id: createId('pth'),
    name: opts.name ?? countName(label, map.paths.map((p) => p.name)),
    layerId: layerForKind(map, 'paths', opts.layerId),
    kind,
    points: points.map((p) => ({ x: p.x, y: p.y })),
    loop: opts.loop ?? false,
  };
  if (opts.team) path.team = opts.team;
  map.paths.push(path);
  return path;
}

// ------------------------------------------------------------------ transforms

export type ElementTransform =
  | { kind: 'translate'; dx: number; dy: number }
  | { kind: 'scale'; anchor: Vec2; sx: number; sy: number }
  | { kind: 'rotate'; center: Vec2; degrees: number };

export function transformPointBy(p: Vec2, t: ElementTransform): Vec2 {
  switch (t.kind) {
    case 'translate':
      return { x: p.x + t.dx, y: p.y + t.dy };
    case 'scale':
      return { x: t.anchor.x + (p.x - t.anchor.x) * t.sx, y: t.anchor.y + (p.y - t.anchor.y) * t.sy };
    case 'rotate':
      return rotatePoint(p, t.center, t.degrees);
  }
}

function normalizeAngle(deg: number): number {
  const d = ((deg % 360) + 360) % 360;
  return Math.round(d * 1e6) / 1e6;
}

/** Move, resize or rotate elements. Elements on locked layers are left untouched. */
export function applyTransform(map: GameMap, refs: ElementRef[], t: ElementTransform): ElementRef[] {
  const done: ElementRef[] = [];
  for (const ref of refs) {
    const el = getElement(map, ref);
    if (!el || !isLayerEditable(map, elementLayer(el))) continue;
    if (ref.kind === 'entity') {
      const e = el as EntityInstance;
      e.position = transformPointBy(e.position, t);
      if (t.kind === 'rotate') e.rotation = normalizeAngle(e.rotation + t.degrees);
      if (t.kind === 'scale') e.scale = Math.max(0.05, Math.round(e.scale * Math.sqrt(Math.abs(t.sx * t.sy)) * 1000) / 1000);
    } else if (ref.kind === 'path') {
      const p = el as MapPath;
      p.points = p.points.map((pt) => transformPointBy(pt, t));
    } else {
      const s = el as MapShape | MapZone;
      s.geometry = mapGeometry(s.geometry, (pt) => transformPointBy(pt, t));
      if (t.kind === 'scale' && t.sx * t.sy < 0) {
        // mirrored by a negative scale: restore ring orientation
        s.geometry = unionGeometry(s.geometry);
      }
    }
    done.push(ref);
  }
  return done;
}

/** Remove elements. Returns what was removed. */
export function deleteElements(map: GameMap, refs: ElementRef[]): ElementRef[] {
  const removed: ElementRef[] = [];
  for (const ref of refs) {
    const el = getElement(map, ref);
    if (!el || !isLayerEditable(map, elementLayer(el))) continue;
    const list = (ref.kind === 'entity' ? map.entities : ref.kind === 'shape' ? map.shapes : ref.kind === 'zone' ? map.zones : map.paths) as AnyElement[];
    list.splice(list.indexOf(el), 1);
    removed.push(ref);
  }
  return removed;
}

/** Duplicate elements with an offset (new ids, no symmetry links). */
export function duplicateElements(map: GameMap, refs: ElementRef[], offset: Vec2): ElementRef[] {
  const out: ElementRef[] = [];
  const t: ElementTransform = { kind: 'translate', dx: offset.x, dy: offset.y };
  for (const ref of refs) {
    const el = getElement(map, ref);
    if (!el) continue;
    const copy = JSON.parse(JSON.stringify(el)) as AnyElement & { symmetry?: unknown; name?: string };
    delete copy.symmetry;
    if (ref.kind === 'entity') {
      const e = copy as EntityInstance;
      e.id = createId('ent');
      e.source = 'placed';
      e.name = e.name ? `${e.name} copy` : e.name;
      map.entities.push(e);
    } else if (ref.kind === 'shape') {
      const s = copy as MapShape;
      s.id = createId('shp');
      s.source = 'drawn';
      delete s.importRegionId;
      map.shapes.push(s);
    } else if (ref.kind === 'zone') {
      const z = copy as MapZone;
      z.id = createId('zon');
      z.name = `${z.name} copy`;
      map.zones.push(z);
    } else {
      const p = copy as MapPath;
      p.id = createId('pth');
      p.name = `${p.name} copy`;
      map.paths.push(p);
    }
    out.push({ kind: ref.kind, id: copy.id });
  }
  applyTransform(map, out, t);
  return out;
}

// ------------------------------------------------------------------ symmetry guidance

export type SymmetryGhost =
  | { id: string; kind: 'paint'; geometry: PolygonGeom[]; target: DrawTarget; label: string }
  | { id: string; kind: 'erase'; geometry: PolygonGeom[]; erase: EraseOptions; label: string }
  | { id: string; kind: 'element'; element: SymmetricElement; sourceId: string; label: string }
  | { id: string; kind: 'resync'; sourceId: string; sourceKind: ElementKind; preview: SymmetricElement; label: string };

export function drawTargetMode(project: EdenProject, map: GameMap, target: DrawTarget): SymmetryMode {
  const r = resolveDrawTarget(project, target);
  return r.kind === 'shape' ? shapeMode(map, { categoryId: r.categoryId }) : modeFor(map.symmetry, r.categoryId ?? 'zone', 'zone');
}

export function eraseMode(map: GameMap, opts: EraseOptions): SymmetryMode {
  return opts.categoryId ? modeFor(map.symmetry, opts.categoryId, 'shape') : modeFor(map.symmetry, 'shape');
}

function mirrorGeometry(map: GameMap, g: PolygonGeom[]): PolygonGeom[] {
  return transformGeometry(g, map.symmetry.type, map.symmetry.origin);
}

/** Guidance for a paint operation (brush strokes, fills). Undefined when off or self-symmetric. */
export function paintSymmetry(project: EdenProject, map: GameMap, geometry: PolygonGeom[], target: DrawTarget): { mode: SymmetryMode; ghost?: SymmetryGhost } {
  const mode = drawTargetMode(project, map, target);
  if (mode === 'off' || isGeometrySelfSymmetric(geometry, map.symmetry)) return { mode: 'off' };
  return { mode, ghost: { id: createId('gst'), kind: 'paint', geometry: mirrorGeometry(map, geometry), target, label: 'Mirrored painting' } };
}

export function eraseSymmetry(map: GameMap, geometry: PolygonGeom[], opts: EraseOptions): { mode: SymmetryMode; ghost?: SymmetryGhost } {
  const mode = eraseMode(map, opts);
  if (mode === 'off' || isGeometrySelfSymmetric(geometry, map.symmetry)) return { mode: 'off' };
  return { mode, ghost: { id: createId('gst'), kind: 'erase', geometry: mirrorGeometry(map, geometry), erase: opts, label: 'Mirrored erase' } };
}

function elementLabel(el: SymmetricElement): string {
  const it = el.item as { name?: string };
  return it.name ?? el.kind;
}

/**
 * Guidance for a newly created element. In automatic mode the counterpart should be created
 * right away (call acceptGhost); in guided mode the ghost is shown for review.
 */
export function elementSymmetry(map: GameMap, ref: ElementRef): { mode: SymmetryMode; ghost?: SymmetryGhost } {
  const el = toSymmetric(map, ref);
  if (!el) return { mode: 'off' };
  const mode = elementMode(map, el);
  if (mode === 'off') return { mode };
  const suggestion = suggestCounterpart(map, el);
  if (!suggestion) return { mode: 'off' };
  return { mode, ghost: { id: createId('gst'), kind: 'element', element: suggestion, sourceId: ref.id, label: `Counterpart of ${elementLabel(el)}` } };
}

/** Find the counterpart(s) linked to a source element. */
export function counterpartsOf(map: GameMap, ref: ElementRef): ElementRef[] {
  const el = getElement(map, ref) as { symmetry?: { groupId: string; role: string } } | undefined;
  if (!el?.symmetry) return [];
  const gid = el.symmetry.groupId;
  const out: ElementRef[] = [];
  const scan = (kind: ElementKind, items: AnyElement[]) => {
    for (const it of items) {
      const s = (it as { symmetry?: { groupId: string } }).symmetry;
      if (s?.groupId === gid && it.id !== ref.id) out.push({ kind, id: it.id });
    }
  };
  scan('entity', map.entities);
  scan('shape', map.shapes);
  scan('zone', map.zones);
  scan('path', map.paths);
  return out;
}

/**
 * After a linked element was modified: in automatic mode the counterpart follows (unless it was
 * deliberately placed elsewhere); in guided mode a ghost offers to update it. Editing a
 * counterpart itself marks it as deviated so automatic mode leaves it alone.
 */
export function afterModify(map: GameMap, refs: ElementRef[]): { ghosts: SymmetryGhost[]; resynced: string[] } {
  const ghosts: SymmetryGhost[] = [];
  const resynced: string[] = [];
  const touched = new Set(refs.map((r) => r.id));
  for (const ref of refs) {
    const el = getElement(map, ref) as (AnyElement & { symmetry?: { role: string; deviated?: boolean; groupId: string } }) | undefined;
    if (!el?.symmetry) continue;
    if (el.symmetry.role === 'counterpart') {
      // moved together with its source (e.g. both selected): nothing to do
      const partners = counterpartsOf(map, ref);
      if (partners.some((p) => touched.has(p.id))) continue;
      el.symmetry.deviated = true;
      continue;
    }
    const partners = counterpartsOf(map, ref).filter((p) => !touched.has(p.id));
    if (partners.length === 0) continue;
    const sym = toSymmetric(map, ref)!;
    const mode = elementMode(map, sym);
    if (mode === 'automatic') {
      const next = resyncCounterpart(map, ref.id);
      map.entities = next.entities;
      map.shapes = next.shapes;
      map.paths = next.paths;
      map.zones = next.zones;
      resynced.push(...partners.map((p) => p.id));
    } else if (mode === 'guided') {
      const partner = getElement(map, partners[0]) as { symmetry?: { deviated?: boolean } } | undefined;
      if (partner?.symmetry?.deviated) continue;
      const preview = suggestCounterpart(map, sym);
      if (preview) ghosts.push({ id: createId('gst'), kind: 'resync', sourceId: ref.id, sourceKind: ref.kind, preview, label: `Update the counterpart of ${elementLabel(sym)}` });
    }
  }
  return { ghosts, resynced };
}

function anchorOf(el: SymmetricElement): Vec2 {
  if (el.kind === 'entity') return el.item.position;
  if (el.kind === 'path') return el.item.points[0] ?? { x: 0, y: 0 };
  const b = geometryBounds(el.item.geometry);
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
}

/**
 * Accept a ghost. With `at`, the counterpart is placed at another location (keeping the link,
 * marked as deviated so reviews and automatic mode respect the choice).
 */
export function acceptGhost(project: EdenProject, map: GameMap, ghost: SymmetryGhost, opts: { at?: Vec2; paintOver?: boolean } = {}): ElementRef | undefined {
  switch (ghost.kind) {
    case 'paint': {
      let geometry = ghost.geometry;
      if (opts.at) {
        const b = geometryBounds(geometry);
        geometry = mapGeometry(geometry, (p) => ({ x: p.x + opts.at!.x - (b.minX + b.maxX) / 2, y: p.y + opts.at!.y - (b.minY + b.maxY) / 2 }));
      }
      const r = paintArea(project, map, geometry, ghost.target, { merge: true, paintOver: opts.paintOver ?? true });
      return r.created ?? r.merged;
    }
    case 'erase':
      eraseArea(map, ghost.geometry, ghost.erase);
      return undefined;
    case 'resync': {
      for (const p of counterpartsOf(map, { kind: ghost.sourceKind, id: ghost.sourceId })) {
        const el = getElement(map, p) as { symmetry?: { deviated?: boolean } } | undefined;
        if (el?.symmetry) delete el.symmetry.deviated;
      }
      const next = resyncCounterpart(map, ghost.sourceId);
      map.entities = next.entities;
      map.shapes = next.shapes;
      map.paths = next.paths;
      map.zones = next.zones;
      return counterpartsOf(map, { kind: ghost.sourceKind, id: ghost.sourceId })[0];
    }
    case 'element': {
      const el = JSON.parse(JSON.stringify(ghost.element)) as SymmetricElement;
      const sourceRef = { kind: el.kind, id: ghost.sourceId };
      const source = getElement(map, sourceRef);
      if (!source) return undefined;
      const sym = el.item.symmetry!;
      if (opts.at) {
        const a = anchorOf(el);
        const t: ElementTransform = { kind: 'translate', dx: opts.at.x - a.x, dy: opts.at.y - a.y };
        if (el.kind === 'entity') el.item.position = transformPointBy(el.item.position, t);
        else if (el.kind === 'path') el.item.points = el.item.points.map((p) => transformPointBy(p, t));
        else el.item.geometry = mapGeometry(el.item.geometry, (p) => transformPointBy(p, t));
        sym.deviated = true;
      }
      // link the source to the same group
      Object.assign(source, linkSource(source as never, sym.groupId, sym.transform));
      if (el.kind === 'entity') map.entities.push(el.item);
      else if (el.kind === 'shape') map.shapes.push(el.item);
      else if (el.kind === 'zone') map.zones.push(el.item);
      else map.paths.push(el.item);
      return { kind: el.kind, id: el.item.id };
    }
  }
}

/** Create counterparts for elements that have none (from the symmetry review). */
export function createMissingCounterpart(map: GameMap, ref: ElementRef): ElementRef | undefined {
  const el = toSymmetric(map, ref);
  if (!el) return undefined;
  const suggestion = suggestCounterpart(map, el);
  if (!suggestion) return undefined;
  const ghost: SymmetryGhost = { id: createId('gst'), kind: 'element', element: suggestion, sourceId: ref.id, label: '' };
  return acceptGhost(undefined as unknown as EdenProject, map, ghost);
}

/** Distance in meters from a point to the outline of an element (for snapping/hover). */
export function geometryAt(map: GameMap, ref: ElementRef): PolygonGeom[] | undefined {
  const el = getElement(map, ref);
  if (!el) return undefined;
  if (ref.kind === 'shape' || ref.kind === 'zone') return (el as MapShape).geometry;
  return undefined;
}
