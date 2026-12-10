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
/** Absorbed by the region around it: noise, shading, details or text drawn on top of something else. */
export const MERGE = 'merge';
/**
 * A boundary line (an outline drawn between areas, not a wall): every pixel of it goes to the nearest area
 * on either side, so the areas meet in the middle of the line and nothing is left between them.
 */
export const OUTLINE = 'outline';

export interface ImportAssignments {
  /** clusterId -> categoryId | 'ignore' | 'merge' | 'outline' */
  colors: Record<string, string>;
  /** regionId -> categoryId | 'ignore' | 'merge' | 'outline' (overrides the region's color) */
  regions: Record<string, string>;
}

/** True when a region is absorbed by its surroundings: 'merge' on the region, or on its color without a region override. */
export function isMergedRegion(assignments: ImportAssignments, region: ImportRegion): boolean {
  const own = assignments.regions[region.id];
  return own === MERGE || (own === undefined && assignments.colors[region.clusterId] === MERGE);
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
  | { kind: 'inside-marker'; regionId: string; clusterId: string; markerRegionId: string; pixelCount: number; suggestion: 'merge'; message: string }
  | { kind: 'marker-outline'; regionId: string; clusterId: string; markerRegionId: string; pixelCount: number; suggestion: 'merge'; message: string }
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
  const outlines = markerOutlines(analysis, assignments, catById);
  // typical size of the marks of each entity category, to notice specks far smaller than the rest
  const markSizes = new Map<string, number[]>();
  for (const r of analysis.regions) {
    const id = assignments.regions[r.id] ?? assignments.colors[r.clusterId];
    if (catById.get(id ?? '')?.kind === 'entity') markSizes.set(id!, [...(markSizes.get(id!) ?? []), r.pixelCount]);
  }
  const typicalMark = new Map([...markSizes].map(([id, sizes]) => [id, [...sizes].sort((x, y) => x - y)[Math.floor(sizes.length / 2)]]));
  for (const r of analysis.regions) {
    if (assignments.regions[r.id]) continue;
    const ring = outlines.get(r.index);
    if (ring) {
      const cat = catById.get(assignments.colors[r.clusterId] ?? '');
      out.push({
        kind: 'marker-outline',
        regionId: r.id,
        clusterId: r.clusterId,
        markerRegionId: ring.marker.id,
        pixelCount: r.pixelCount,
        suggestion: 'merge',
        message: `A thin ${cat ? cat.name.toLowerCase() : 'unassigned'} ring (${r.pixelCount} px) is drawn around ${article(ring.category.name)} marker. Is it only the marker's outline?`,
      });
      continue;
    }
    const catId = assignments.colors[r.clusterId];
    const cat = catId ? catById.get(catId) : undefined;
    if (cat && cat.kind === 'entity') {
      // small marks are expected for entities; a speck far smaller than the other marks of its kind, not touching
      // one of them, is more likely a stray pixel (anti-aliasing, a detail of another drawing) than an entity
      const typical = typicalMark.get(catId!) ?? 0;
      if (r.pixelCount < analysis.settings.minRegionPixels && r.pixelCount < 0.25 * typical && !touchesSameCategory(analysis, assignments, r, catId!)) {
        out.push({
          kind: 'small-region',
          regionId: r.id,
          clusterId: r.clusterId,
          pixelCount: r.pixelCount,
          suggestion: 'merge',
          message: `A tiny ${cat.name.toLowerCase()} mark (${r.pixelCount} px, most are about ${typical} px) was found. Is it noise?`,
        });
      }
      continue;
    }
    if (catId === IGNORE || catId === MERGE || catId === OUTLINE) continue;
    // something drawn inside a marker (a label, a detail of an emblem) is most likely part of the marker
    const marker = cat ? markerAround(analysis, assignments, catById, r) : undefined;
    if (cat && marker) {
      out.push({
        kind: 'inside-marker',
        regionId: r.id,
        clusterId: r.clusterId,
        markerRegionId: marker.region.id,
        pixelCount: r.pixelCount,
        suggestion: 'merge',
        message: `A ${cat.name.toLowerCase()} spot (${r.pixelCount} px) is drawn inside ${article(marker.category.name)} marker. Is it part of the marker (a label or detail)?`,
      });
      continue;
    }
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

/**
 * Category assigned to a region after color + region assignments. A merged region resolves to the region
 * around it; a boundary line resolves to OUTLINE (its pixels are split between its neighbours on conversion).
 */
export function effectiveRegionCategory(
  analysis: ImportAnalysis,
  assignments: ImportAssignments,
  region: ImportRegion,
): string | undefined {
  const own = assignments.regions[region.id];
  if (own && own !== MERGE) return own;
  if (isMergedRegion(assignments, region)) {
    const neighbour = surroundingRegion(analysis, region);
    if (neighbour && !isMergedRegion(assignments, neighbour)) return effectiveRegionCategory(analysis, assignments, neighbour);
    return IGNORE;
  }
  return assignments.colors[region.clusterId];
}

/**
 * The region map after boundary lines are split: every pixel of a region that resolves to OUTLINE is given to the
 * nearest pixel of another region (breadth-first, so a line between two areas is shared down its middle).
 */
export function splitOutlines(analysis: ImportAnalysis, assignments: ImportAssignments): Int32Array {
  const { width: w, height: h, regionMap } = analysis;
  const effective = analysis.regions.map((r) => effectiveRegionCategory(analysis, assignments, r));
  const outline = effective.map((c) => c === OUTLINE);
  if (!outline.some(Boolean)) return regionMap;
  const map = Int32Array.from(regionMap);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  const done = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (map[i] < 0 || !outline[map[i]]) {
      done[i] = 1;
      // the background is not an area: a line between an area and the background (the edge of the map) goes to the area
      if (map[i] >= 0 && effective[map[i]] !== IGNORE) queue[tail++] = i;
    }
  }
  while (head < tail) {
    const i = queue[head++];
    const x = i % w;
    const y = (i - x) / w;
    const neighbours = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
    for (const j of neighbours) {
      if (j < 0 || done[j]) continue;
      done[j] = 1;
      map[j] = map[i];
      queue[tail++] = j;
    }
  }
  return map;
}

function touchesSameCategory(analysis: ImportAnalysis, assignments: ImportAssignments, region: ImportRegion, categoryId: string): boolean {
  for (const ri of borderCounts(analysis, region, analysis.regionMap).counts.keys()) {
    if (effectiveRegionCategory(analysis, assignments, analysis.regions[ri]) === categoryId) return true;
  }
  return false;
}

function article(name: string): string {
  const n = name.toLowerCase();
  return `${/^[aeiou]/.test(n) ? 'an' : 'a'} ${n}`;
}

/**
 * Thin rings drawn around entity markers (a dark outline around a dot, often found as several arcs): the
 * regions of one area category that cover at least 80% of a marker's border, together no bigger than three
 * times the marker, each also touching something outside it. Keyed by region index.
 */
export function markerOutlines(
  analysis: ImportAnalysis,
  assignments: ImportAssignments,
  catById: Map<string, SemanticCategory>,
): Map<number, { marker: ImportRegion; category: SemanticCategory }> {
  const { width: w, height: h, regionMap, regions } = analysis;
  const out = new Map<number, { marker: ImportRegion; category: SemanticCategory }>();
  const effective = regions.map((r) => effectiveRegionCategory(analysis, assignments, r));
  const cat = effective.map((id) => catById.get(id ?? ''));
  // marker pieces (a marker's own regions and details merged into it) that touch are one marker
  const parent = regions.map((r) => r.index);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const isMarker = (ri: number) => cat[ri]?.kind === 'entity';
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = regionMap[y * w + x];
      if (a < 0 || !isMarker(a)) continue;
      for (const j of [x + 1 < w ? y * w + x + 1 : -1, y + 1 < h ? (y + 1) * w + x : -1]) {
        const b = j < 0 ? -1 : regionMap[j];
        if (b < 0 || b === a || cat[b] !== cat[a]) continue;
        const ra = find(a);
        const rb = find(b);
        if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
      }
    }
  }
  const groups = new Map<number, number[]>();
  for (const r of regions) {
    if (!isMarker(r.index)) continue;
    const g = find(r.index);
    groups.set(g, [...(groups.get(g) ?? []), r.index]);
  }
  for (const members of groups.values()) {
    const inGroup = new Set(members);
    const touching = new Map<number, number>();
    let total = 0;
    for (const m of members) {
      for (const [ri, c] of borderCounts(analysis, regions[m], regionMap).counts) {
        // boundary lines, ignored colors and merged details are not ground: they do not count
        if (inGroup.has(ri) || effective[ri] === OUTLINE || effective[ri] === IGNORE || isMergedRegion(assignments, regions[ri])) continue;
        touching.set(ri, (touching.get(ri) ?? 0) + c);
        total += c;
      }
    }
    if (total === 0) continue;
    const byCategory = new Map<string, number[]>();
    for (const ri of touching.keys()) {
      const own = assignments.regions[regions[ri].id] ?? assignments.colors[regions[ri].clusterId];
      if (!own || catById.get(own)?.kind !== 'area' || isMergedRegion(assignments, regions[ri])) continue;
      byCategory.set(own, [...(byCategory.get(own) ?? []), ri]);
    }
    const markerPixels = members.reduce((n, m) => n + regions[m].pixelCount, 0);
    for (const ring of byCategory.values()) {
      const covered = ring.reduce((n, ri) => n + touching.get(ri)!, 0);
      const pixels = ring.reduce((n, ri) => n + regions[ri].pixelCount, 0);
      if (covered < 0.8 * total || pixels > 3 * markerPixels) continue;
      // each piece of a ring also touches the ground outside it
      const outside = ring.every((ri) => [...borderCounts(analysis, regions[ri], regionMap).counts.keys()].some((n) => !inGroup.has(n) && !ring.includes(n)));
      if (!outside) continue;
      const marker = regions[members.reduce((best, m) => (regions[m].pixelCount > regions[best].pixelCount ? m : best), members[0])];
      for (const ri of ring) out.set(ri, { marker, category: cat[marker.index]! });
    }
  }
  return out;
}

/**
 * The entity marker a region is drawn inside: at least 80% of its outside border touches regions that are
 * (or merge into) entity markers. Returns the marker region it touches most.
 */
export function markerAround(
  analysis: ImportAnalysis,
  assignments: ImportAssignments,
  catById: Map<string, SemanticCategory>,
  region: ImportRegion,
): { region: ImportRegion; category: SemanticCategory } | undefined {
  // a spot inside a marker is enclosed (not at the edge of the image) and smaller than the marker
  const { minX, minY, maxX, maxY } = region.bbox;
  if (minX === 0 || minY === 0 || maxX === analysis.width - 1 || maxY === analysis.height - 1) return undefined;
  const { counts, total } = borderCounts(analysis, region, analysis.regionMap);
  if (total === 0) return undefined;
  let onMarkers = 0;
  let markerPixels = 0;
  let best: { region: ImportRegion; category: SemanticCategory; count: number } | undefined;
  for (const [ri, c] of counts) {
    const neighbour = analysis.regions[ri];
    const cat = catById.get(effectiveRegionCategory(analysis, assignments, neighbour) ?? '');
    if (cat?.kind !== 'entity') continue;
    onMarkers += c;
    markerPixels += neighbour.pixelCount;
    if (!best || c > best.count) best = { region: neighbour, category: cat, count: c };
  }
  if (!best || onMarkers < 0.8 * total || region.pixelCount > markerPixels) return undefined;
  return { region: best.region, category: best.category };
}

/** The region (index) that most of a set of regions' outside border touches, among regions accepted by `ok`; -1 if none. */
function groundAround(
  analysis: ImportAnalysis,
  regionMap: Int32Array,
  members: Set<number>,
  boxes: { minX: number; minY: number; maxX: number; maxY: number }[],
  ok: (regionIndex: number) => boolean,
): number {
  const { width: w, height: h } = analysis;
  const counts = new Map<number, number>();
  const minX = Math.max(0, Math.min(...boxes.map((b) => b.minX)) - 1);
  const minY = Math.max(0, Math.min(...boxes.map((b) => b.minY)) - 1);
  const maxX = Math.min(w - 1, Math.max(...boxes.map((b) => b.maxX)) + 1);
  const maxY = Math.min(h - 1, Math.max(...boxes.map((b) => b.maxY)) + 1);
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (!members.has(regionMap[y * w + x])) continue;
      for (const [xx, yy] of [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ]) {
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const r = regionMap[yy * w + xx];
        if (r < 0 || members.has(r) || !ok(r)) continue;
        counts.set(r, (counts.get(r) ?? 0) + 1);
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
  return best;
}

/** How many border pixels of a region touch each other region (4-neighbourhood). */
function borderCounts(analysis: ImportAnalysis, region: ImportRegion, regionMap: Int32Array): { counts: Map<number, number>; total: number } {
  const { width: w, height: h } = analysis;
  const counts = new Map<number, number>();
  let total = 0;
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
        if (r !== region.index && r >= 0) {
          counts.set(r, (counts.get(r) ?? 0) + 1);
          total++;
        }
      }
    }
  }
  return { counts, total };
}

/** The region that most of a region's border touches. */
export function surroundingRegion(analysis: ImportAnalysis, region: ImportRegion, regionMap: Int32Array = analysis.regionMap): ImportRegion | undefined {
  const { counts } = borderCounts(analysis, region, regionMap);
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

/**
 * Where the whole source image lies in map coordinates (meters) when only part of it (analysis.crop) was
 * mapped onto the map: used to place the reference overlay so it lines up with the imported geometry.
 */
export function importReferencePlacement(analysis: ImportAnalysis): { x: number; y: number; width: number; height: number } {
  const { crop, sourceWidth, sourceHeight, settings } = analysis;
  const sx = settings.mapWidth / crop.width;
  const sy = settings.mapHeight / crop.height;
  return { x: -crop.x * sx, y: -crop.y * sy, width: sourceWidth * sx, height: sourceHeight * sy };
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

  // Boundary lines are shared out between the regions on each side of them.
  const regionMap = splitOutlines(analysis, assignments);

  // Resolve each region to its owner region (merge -> surrounding) and its category.
  const owner = new Int32Array(analysis.regions.length);
  for (const r of analysis.regions) {
    let cur = r;
    let guard = 0;
    while (isMergedRegion(assignments, cur) && guard++ < 32) {
      const s = surroundingRegion(analysis, cur, regionMap) ?? surroundingRegion(analysis, cur);
      if (!s) break;
      cur = s;
    }
    owner[r.index] = cur.index;
  }
  // category of each region's owner (joining marker pieces below keeps it: only same-category owners are joined)
  const ownerCat = analysis.regions.map((r) => catById.get(effectiveRegionCategory(analysis, assignments, analysis.regions[owner[r.index]]) ?? ''));
  const ownerCategory = (ri: number) => ownerCat[ri];

  // An entity marker drawn in several pieces (an emblem with rings, a dot with an outline whose pieces are
  // merged) is one entity: owners of the same entity category that touch are joined.
  const group = Int32Array.from(owner);
  const find = (i: number): number => {
    while (group[i] !== i) {
      group[i] = group[group[i]];
      i = group[i];
    }
    return i;
  };
  {
    const w = analysis.width;
    const h = analysis.height;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const a = regionMap[y * w + x];
        if (a < 0) continue;
        const ca = ownerCategory(a);
        if (ca?.kind !== 'entity') continue;
        for (const j of [x + 1 < w ? y * w + x + 1 : -1, y + 1 < h ? (y + 1) * w + x : -1]) {
          if (j < 0) continue;
          const b = regionMap[j];
          if (b < 0 || owner[b] === owner[a] || ownerCategory(b) !== ca) continue;
          const ra = find(owner[a]);
          const rb = find(owner[b]);
          if (ra !== rb) group[Math.max(ra, rb)] = Math.min(ra, rb);
        }
      }
    }
  }
  let joinedMarkers = 0;
  for (let i = 0; i < owner.length; i++) {
    const g = find(owner[i]);
    if (g !== owner[i] && owner[i] === i) joinedMarkers++;
    owner[i] = g;
  }
  if (joinedMarkers > 0) warnings.push(`${joinedMarkers} marker piece(s) touching another marker of the same kind were joined into one entity.`);

  // Bounding box of every region on the outline-split map.
  const bboxes = analysis.regions.map(() => ({ minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }));
  const bboxOf = (ri: number) => (bboxes[ri].minX <= bboxes[ri].maxX ? bboxes[ri] : analysis.regions[ri].bbox);
  for (let y = 0; y < analysis.height; y++) {
    for (let x = 0; x < analysis.width; x++) {
      const ri = regionMap[y * analysis.width + x];
      if (ri < 0) continue;
      const b = bboxes[ri];
      if (x < b.minX) b.minX = x;
      if (y < b.minY) b.minY = y;
      if (x > b.maxX) b.maxX = x;
      if (y > b.maxY) b.maxY = y;
    }
  }

  // A marker for an entity (spawn, camp, turret...) is drawn on top of the ground around it: the area
  // under the marker belongs to the area that surrounds the whole marker, so markers do not leave holes in
  // the ground (a spawn standing over nothing). Entities themselves still use only their own pixels.
  const areaOwner = Int32Array.from(owner);
  let markersOnGround = 0;
  const markerMembers = new Map<number, number[]>();
  for (let i = 0; i < owner.length; i++) {
    if (ownerCategory(i)?.kind !== 'entity') continue;
    const list = markerMembers.get(owner[i]) ?? [];
    list.push(i);
    markerMembers.set(owner[i], list);
  }
  for (const members of markerMembers.values()) {
    const ground = groundAround(analysis, regionMap, new Set(members), members.map(bboxOf), (ri) => {
      const cat = ownerCategory(ri);
      return cat !== undefined && cat.kind !== 'entity' && cat.kind !== 'ignore';
    });
    if (ground < 0) continue;
    for (const m of members) areaOwner[m] = owner[ground];
    markersOnGround++;
  }

  const shapes: MapShape[] = [];
  const zones: MapZone[] = [];
  const entities: EntityInstance[] = [];
  const entityCounters = new Map<string, number>();

  const ownerIds = [...new Set(owner)];
  for (const oi of ownerIds) {
    const region = analysis.regions[oi];
    const catId = effectiveRegionCategory(analysis, assignments, region);
    if (!catId || catId === IGNORE || catId === OUTLINE) continue;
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
      const b = bboxOf(m);
      bbox.minX = Math.min(bbox.minX, b.minX);
      bbox.minY = Math.min(bbox.minY, b.minY);
      bbox.maxX = Math.max(bbox.maxX, b.maxX);
      bbox.maxY = Math.max(bbox.maxY, b.maxY);
    }
    const memberSet = new Set(members);
    const inside = (x: number, y: number) =>
      x >= 0 && y >= 0 && x < analysis.width && y < analysis.height && memberSet.has(regionMap[y * analysis.width + x]);

    if (cat.kind === 'entity') {
      const typeId = cat.entityTypeId ?? 'custom';
      const type = registry.entityType(typeId);
      const count = (entityCounters.get(cat.id) ?? 0) + 1;
      entityCounters.set(cat.id, count);
      // centre of all the marker's pieces (the region itself, pieces joined to it and details merged into it)
      let px = 0;
      let py = 0;
      let pixels = 0;
      for (const m of members) {
        const r = analysis.regions[m];
        px += r.centroid.x * r.pixelCount;
        py += r.centroid.y * r.pixelCount;
        pixels += r.pixelCount;
      }
      const position = { x: (px / pixels) * scaleX, y: (py / pixels) * scaleY };
      const overrides: PropertyBag = {};
      const areaM2 = pixels * scaleX * scaleY;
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
