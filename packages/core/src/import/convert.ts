/**
 * Smart Map Import, step 2: ask, confirm, convert.
 *
 * The developer assigns a semantic category to every detected color (and optionally to
 * individual regions). Ambiguities are listed so they can be confirmed. Conversion produces
 * editable map shapes, zones and entities that preserve the original layout and proportions.
 */
import { createId } from '../ids.js';
import { centroid as ringCentroid, geometryArea } from '../geometry.js';
import type {
  EntityInstance,
  GameMap,
  ImportRecord,
  MapShape,
  MapZone,
  PropertyBag,
  SemanticCategory,
} from '../schema.js';
import { defaultRegistry, type Registry } from '../registry.js';
import { type Lab, deltaE, hexToRgb, rgbToLab } from './color.js';
import type { ImportAnalysis, ImportRegion } from './analyze.js';
import { polygonsToMapGeometry, ringsToPolygons, traceMask } from './trace.js';

export const IGNORE = 'ignore';

export interface ImportAssignments {
  /** clusterId -> categoryId | 'ignore' */
  colors: Record<string, string>;
  /** regionId -> categoryId | 'ignore' | 'merge' (merge = treat as noise, absorbed by surroundings) */
  regions: Record<string, string>;
}

export interface CategorySuggestion {
  categoryId: string;
  confidence: number;
}

/** Suggest a category for a color by comparing it with category colors. Never applied automatically. */
export function suggestCategory(color: Lab, categories: SemanticCategory[]): CategorySuggestion | undefined {
  let best: CategorySuggestion | undefined;
  for (const c of categories) {
    const d = deltaE(color, rgbToLab(hexToRgb(c.color)));
    const confidence = Math.max(0, 1 - d / 40);
    if (confidence > 0 && (!best || confidence > best.confidence)) best = { categoryId: c.id, confidence };
  }
  return best;
}

export type Ambiguity =
  | { kind: 'unassigned-color'; clusterId: string; message: string }
  | { kind: 'small-region'; regionId: string; clusterId: string; pixelCount: number; suggestion: 'merge'; message: string }
  | { kind: 'unmatched-pixels'; count: number; message: string }
  | { kind: 'blend-colors'; colors: string[]; message: string };

/**
 * Everything the developer must confirm before conversion. An empty list means the import is
 * fully specified.
 */
export function listAmbiguities(
  analysis: ImportAnalysis,
  assignments: ImportAssignments,
  categories: SemanticCategory[],
  acknowledged: { unmatched?: boolean; blends?: boolean } = {},
): Ambiguity[] {
  const out: Ambiguity[] = [];
  for (const c of analysis.clusters) {
    if (!assignments.colors[c.id]) {
      out.push({ kind: 'unassigned-color', clusterId: c.id, message: `What does the color ${c.color} represent?` });
    }
  }
  const catById = new Map(categories.map((c) => [c.id, c]));
  for (const r of analysis.regions) {
    if (assignments.regions[r.id]) continue;
    const catId = assignments.colors[r.clusterId];
    const cat = catId ? catById.get(catId) : undefined;
    if (cat && cat.kind === 'entity') continue; // small marks are expected for entities
    if (catId === IGNORE) continue;
    if (r.pixelCount < analysis.settings.minRegionPixels) {
      out.push({
        kind: 'small-region',
        regionId: r.id,
        clusterId: r.clusterId,
        pixelCount: r.pixelCount,
        suggestion: 'merge',
        message: `A small ${cat ? cat.name.toLowerCase() : 'unassigned'} spot (${r.pixelCount} px) was found. Is it noise?`,
      });
    }
  }
  if (analysis.unmatchedPixels > 0 && !acknowledged.unmatched) {
    out.push({
      kind: 'unmatched-pixels',
      count: analysis.unmatchedPixels,
      message: `${analysis.unmatchedPixels} pixels matched no main color and were filled from their neighbours. Check the preview.`,
    });
  }
  if (analysis.blendColors.length > 0 && !acknowledged.blends) {
    out.push({
      kind: 'blend-colors',
      colors: analysis.blendColors,
      message: `${analysis.blendColors.length} in-between colors looked like soft edges and were split between their neighbours.`,
    });
  }
  return out;
}

/** Category assigned to a region after color + region assignments. 'merge' resolves to the surrounding region. */
export function effectiveRegionCategory(
  analysis: ImportAnalysis,
  assignments: ImportAssignments,
  region: ImportRegion,
): string | undefined {
  const own = assignments.regions[region.id];
  if (own && own !== 'merge') return own;
  if (own === 'merge') {
    const neighbour = surroundingRegion(analysis, region);
    if (neighbour && assignments.regions[neighbour.id] !== 'merge') return effectiveRegionCategory(analysis, assignments, neighbour);
    return IGNORE;
  }
  return assignments.colors[region.clusterId];
}

/** The region that most of a region's border touches. */
export function surroundingRegion(analysis: ImportAnalysis, region: ImportRegion): ImportRegion | undefined {
  const { width: w, height: h, regionMap } = analysis;
  const counts = new Map<number, number>();
  const { minX, minY, maxX, maxY } = region.bbox;
  for (let y = Math.max(0, minY - 1); y <= Math.min(h - 1, maxY + 1); y++) {
    for (let x = Math.max(0, minX - 1); x <= Math.min(w - 1, maxX + 1); x++) {
      if (regionMap[y * w + x] !== region.index) continue;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const r = regionMap[yy * w + xx];
        if (r !== region.index && r >= 0) counts.set(r, (counts.get(r) ?? 0) + 1);
      }
    }
  }
  let best = -1;
  let bestC = 0;
  for (const [r, c] of counts) {
    if (c > bestC) {
      bestC = c;
      best = r;
    }
  }
  return best >= 0 ? analysis.regions[best] : undefined;
}

export interface ConversionResult {
  shapes: MapShape[];
  zones: MapZone[];
  entities: EntityInstance[];
  record: ImportRecord;
  warnings: string[];
}

export interface ConversionInput {
  analysis: ImportAnalysis;
  assignments: ImportAssignments;
  categories: SemanticCategory[];
  map: Pick<GameMap, 'layers'>;
  assetId: string;
  fileName: string;
  registry?: Registry;
  now?: Date;
}

/**
 * Convert the analysis into map content. Shapes keep one object per region (separately
 * selectable). Regions marked 'merge' are absorbed into the surrounding region's shape.
 */
export function convertImport(input: ConversionInput): ConversionResult {
  const { analysis, assignments, categories, map, assetId, fileName } = input;
  const registry = input.registry ?? defaultRegistry;
  const settings = analysis.settings;
  const scaleX = settings.mapWidth / analysis.width;
  const scaleY = settings.mapHeight / analysis.height;
  const catById = new Map(categories.map((c) => [c.id, c]));
  const terrainLayer = map.layers.find((l) => l.kind === 'terrain')?.id ?? map.layers[0]?.id ?? 'terrain';
  const zoneLayer = map.layers.find((l) => l.kind === 'zones')?.id ?? terrainLayer;
  const entityLayer = map.layers.find((l) => l.kind === 'entities')?.id ?? terrainLayer;
  const warnings: string[] = [];

  // Resolve each region to its owner region (merge -> surrounding) and its category.
  const owner = new Int32Array(analysis.regions.length);
  for (const r of analysis.regions) {
    let cur = r;
    let guard = 0;
    while (assignments.regions[cur.id] === 'merge' && guard++ < 32) {
      const s = surroundingRegion(analysis, cur);
      if (!s) break;
      cur = s;
    }
    owner[r.index] = cur.index;
  }

  // A marker for an entity (spawn, camp, turret...) is drawn on top of the ground around it: the area
  // under the marker belongs to the region that surrounds it, so markers do not leave holes in the
  // ground (a spawn standing over nothing). Entities themselves still use only their own pixels.
  const areaOwner = Int32Array.from(owner);
  let markersOnGround = 0;
  for (const r of analysis.regions) {
    const o = analysis.regions[owner[r.index]];
    const cat = catById.get(effectiveRegionCategory(analysis, assignments, o) ?? '');
    if (cat?.kind !== 'entity') continue;
    const around = surroundingRegion(analysis, o);
    if (!around) continue;
    const aroundOwner = analysis.regions[owner[around.index]];
    const aroundCat = catById.get(effectiveRegionCategory(analysis, assignments, aroundOwner) ?? '');
    if (!aroundCat || aroundCat.kind === 'entity' || aroundCat.kind === 'ignore') continue;
    areaOwner[r.index] = aroundOwner.index;
    if (r.index === o.index) markersOnGround++;
  }

  const shapes: MapShape[] = [];
  const zones: MapZone[] = [];
  const entities: EntityInstance[] = [];
  const entityCounters = new Map<string, number>();

  const ownerIds = [...new Set(owner)];
  for (const oi of ownerIds) {
    const region = analysis.regions[oi];
    const catId = effectiveRegionCategory(analysis, assignments, region);
    if (!catId || catId === IGNORE) continue;
    const cat = catById.get(catId);
    if (!cat) {
      warnings.push(`Region ${region.id} uses unknown category ${catId}; skipped.`);
      continue;
    }
    if (cat.kind === 'ignore') continue;
    // bbox covering this region and any merged children (and, for areas, the markers drawn on it)
    const members: number[] = [];
    const own = cat.kind === 'entity' ? owner : areaOwner;
    for (let i = 0; i < own.length; i++) if (own[i] === oi) members.push(i);
    const bbox = { ...region.bbox };
    for (const m of members) {
      const b = analysis.regions[m].bbox;
      bbox.minX = Math.min(bbox.minX, b.minX);
      bbox.minY = Math.min(bbox.minY, b.minY);
      bbox.maxX = Math.max(bbox.maxX, b.maxX);
      bbox.maxY = Math.max(bbox.maxY, b.maxY);
    }
    const memberSet = new Set(members);
    const inside = (x: number, y: number) =>
      x >= 0 && y >= 0 && x < analysis.width && y < analysis.height && memberSet.has(analysis.regionMap[y * analysis.width + x]);

    if (cat.kind === 'entity') {
      const typeId = cat.entityTypeId ?? 'custom';
      const type = registry.entityType(typeId);
      const count = (entityCounters.get(cat.id) ?? 0) + 1;
      entityCounters.set(cat.id, count);
      const position = { x: region.centroid.x * scaleX, y: region.centroid.y * scaleY };
      const overrides: PropertyBag = {};
      const areaM2 = region.pixelCount * scaleX * scaleY;
      if (type?.properties.some((p) => p.key === 'footprint')) {
        overrides.footprint = Math.max(0.5, Math.round(Math.sqrt(areaM2 / Math.PI) * 10) / 10);
      }
      let team: string | undefined;
      for (const [k, v] of Object.entries(cat.properties)) {
        if (k === 'team' && typeof v === 'string') team = v;
        else if (type?.properties.some((p) => p.key === k)) overrides[k] = v;
      }
      entities.push({
        id: createId('ent'),
        typeId,
        name: `${cat.name} ${count}`,
        layerId: entityLayer,
        position,
        rotation: 0,
        scale: 1,
        team,
        overrides,
        source: 'imported',
      });
      continue;
    }

    const rings = traceMask(inside, bbox);
    const polys = ringsToPolygons(rings);
    const geometry = polygonsToMapGeometry(polys, {
      simplify: settings.simplify,
      smoothing: settings.smoothing,
      scaleX,
      scaleY,
      minHoleArea: 0,
    });
    if (geometry.length === 0 || geometryArea(geometry) <= 0) continue;

    if (cat.surface === 'zone') {
      zones.push({
        id: createId('zon'),
        name: `${cat.name} ${zones.filter((z) => z.zoneType === (cat.zoneType ?? 'custom')).length + 1}`,
        layerId: zoneLayer,
        zoneType: cat.zoneType ?? 'custom',
        geometry,
        properties: { ...cat.properties, providesGround: true, categoryId: cat.id },
      });
    } else {
      shapes.push({
        id: createId('shp'),
        layerId: terrainLayer,
        categoryId: cat.id,
        geometry,
        source: 'imported',
        importRegionId: region.id,
      });
    }
  }

  const record: ImportRecord = {
    id: createId('imp'),
    assetId,
    fileName,
    importedAt: (input.now ?? new Date()).toISOString(),
    imageWidth: analysis.sourceWidth,
    imageHeight: analysis.sourceHeight,
    settings: { ...settings },
    colorAssignments: { ...assignments.colors },
    regionAssignments: { ...assignments.regions },
    createdShapeIds: shapes.map((s) => s.id),
    createdEntityIds: entities.map((e) => e.id),
  };
  if (markersOnGround > 0) warnings.push(`The ground under ${markersOnGround} entity marker(s) was filled with the area drawn around each marker.`);
  return { shapes, zones, entities, record, warnings };
}

/** Centroid of a shape's first polygon (used for labels). */
export function shapeCenter(shape: MapShape): { x: number; y: number } {
  return ringCentroid(shape.geometry[0]?.outer ?? [{ x: 0, y: 0 }]);
}
