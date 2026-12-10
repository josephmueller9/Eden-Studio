/**
 * Project validation, dependency tracking and impact analysis.
 *
 * - `validateProject` finds broken references and design problems (e.g. a spawn inside a wall).
 * - `findReferences` lists everything that depends on an object, so the editor can explain the
 *   consequences of deleting or changing it before the change is committed.
 */
import type { EdenProject, EntityInstance, GameMap, PolygonGeom, Vec2 } from './schema.js';
import { defaultRegistry, type Registry } from './registry.js';
import { entityValues } from './entities.js';
import { differenceGeometry, distanceToSegment, geometryArea, intersectGeometry, offsetGeometry, pointInGeometry, pointInPolygon, rectPolygon, unionGeometry } from './geometry.js';
import { validateRules } from './rules.js';

export interface ProjectIssue {
  id: string;
  severity: 'error' | 'warning' | 'info';
  area: 'map' | 'entities' | 'rules' | 'data' | 'player';
  message: string;
  /** What the developer can do about it. */
  fix?: string;
  mapId?: string;
  targetId?: string;
}

export type ObjectKind = 'template' | 'path' | 'zone' | 'entity' | 'lootTable' | 'item' | 'currency' | 'buff' | 'team' | 'category' | 'map' | 'mode' | 'layer';

export interface Reference {
  kind: 'entity' | 'rule' | 'map' | 'mode' | 'lootTable' | 'shape' | 'template' | 'zone' | 'path';
  id: string;
  name: string;
  how: string;
  mapId?: string;
}

function walkValues(value: unknown, visit: (v: unknown) => void): void {
  visit(value);
  if (Array.isArray(value)) value.forEach((v) => walkValues(v, visit));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => walkValues(v, visit));
}

function mentions(value: unknown, id: string): boolean {
  let found = false;
  walkValues(value, (v) => {
    if (v === id) found = true;
  });
  return found;
}

/** Everything that refers to the object with the given id. */
export function findReferences(project: EdenProject, kind: ObjectKind, id: string): Reference[] {
  const refs: Reference[] = [];
  for (const m of project.maps) {
    for (const e of m.entities) {
      if (kind === 'template' && e.templateId === id) refs.push({ kind: 'entity', id: e.id, name: e.name ?? e.typeId, how: 'uses this template', mapId: m.id });
      else if (kind === 'team' && e.team === id) refs.push({ kind: 'entity', id: e.id, name: e.name ?? e.typeId, how: 'belongs to this team', mapId: m.id });
      else if (kind === 'layer' && e.layerId === id) refs.push({ kind: 'entity', id: e.id, name: e.name ?? e.typeId, how: 'is on this layer', mapId: m.id });
      else if (mentions(e.overrides, id)) refs.push({ kind: 'entity', id: e.id, name: e.name ?? e.typeId, how: 'refers to it in its properties', mapId: m.id });
    }
    for (const s of m.shapes) {
      if ((kind === 'category' && s.categoryId === id) || (kind === 'layer' && s.layerId === id)) {
        refs.push({ kind: 'shape', id: s.id, name: s.name ?? 'Shape', how: kind === 'category' ? 'is painted with this category' : 'is on this layer', mapId: m.id });
      }
    }
    if (kind === 'layer') {
      for (const p of m.paths) if (p.layerId === id) refs.push({ kind: 'path', id: p.id, name: p.name, how: 'is on this layer', mapId: m.id });
      for (const z of m.zones) if (z.layerId === id) refs.push({ kind: 'zone', id: z.id, name: z.name, how: 'is on this layer', mapId: m.id });
    }
    if (kind === 'team') {
      if (mentions(m.symmetry.teamMap, id)) refs.push({ kind: 'map', id: m.id, name: m.name, how: 'maps this team in its symmetry settings' });
    }
    if (kind === 'template' && mentions(m.symmetry.templateMap, id)) refs.push({ kind: 'map', id: m.id, name: m.name, how: 'maps this template in its symmetry settings' });
  }
  for (const t of project.templates) {
    if (t.id === id) continue;
    if ((kind === 'team' && t.team === id) || mentions(t.properties, id)) refs.push({ kind: 'template', id: t.id, name: t.name, how: 'refers to it' });
  }
  for (const r of project.rules) {
    const s = r.scope;
    const inScope =
      (s.level === 'mode' && s.modeId === id) ||
      (s.level === 'map' && s.mapId === id) ||
      (s.level === 'zone' && s.zoneId === id) ||
      (s.level === 'entity' && (s.entityId === id || s.templateId === id));
    if (inScope) refs.push({ kind: 'rule', id: r.id, name: r.name, how: 'is attached to it' });
    else if (mentions([r.trigger, r.conditions, r.actions], id) || r.overrides === id) refs.push({ kind: 'rule', id: r.id, name: r.name, how: 'mentions it' });
  }
  for (const lt of project.lootTables) {
    if (lt.entries.some((e) => e.refId === id)) refs.push({ kind: 'lootTable', id: lt.id, name: lt.name, how: 'can drop it' });
  }
  if (kind === 'map') for (const mo of project.modes) if (mo.mapId === id) refs.push({ kind: 'mode', id: mo.id, name: mo.name, how: 'is played on this map' });
  return refs;
}

export function describeImpact(refs: Reference[]): string {
  if (refs.length === 0) return 'Nothing else depends on this.';
  const byHow = new Map<string, number>();
  for (const r of refs) byHow.set(`${r.kind} ${r.how}`, (byHow.get(`${r.kind} ${r.how}`) ?? 0) + 1);
  return [...byHow.entries()].map(([k, n]) => `${n} ${k.replace(/^(\w+) /, (_m, w) => (n === 1 ? w : w + 's') + ' that ')}`).join('; ');
}

export function blockingGeometry(project: EdenProject, map: GameMap) {
  const cats = new Map(project.categories.map((c) => [c.id, c]));
  return map.shapes.filter((s) => cats.get(s.categoryId)?.surface === 'blocking').flatMap((s) => s.geometry);
}

export function waterGeometry(project: EdenProject, map: GameMap) {
  const cats = new Map(project.categories.map((c) => [c.id, c]));
  return map.shapes.filter((s) => cats.get(s.categoryId)?.surface === 'water').flatMap((s) => s.geometry);
}

export function walkableSourceGeometry(project: EdenProject, map: GameMap) {
  const cats = new Map(project.categories.map((c) => [c.id, c]));
  const g = map.shapes.filter((s) => cats.get(s.categoryId)?.surface === 'walkable').flatMap((s) => s.geometry);
  for (const z of map.zones) if (z.properties.providesGround) g.push(...z.geometry);
  if (map.baseSurface === 'walkable') g.push(rectPolygon(0, 0, map.width, map.height));
  return g;
}

/**
 * Where the character can stand: walkable ground minus walls and water, shrunk by the character's radius
 * (the same area the build manifest gives Unity's NavMesh and the playtest grid). Each polygon is one
 * connected piece: you cannot walk from one to another.
 */
export function navigableAreas(project: EdenProject, map: GameMap): PolygonGeom[] {
  const ground = intersectGeometry(
    differenceGeometry(differenceGeometry(unionGeometry(walkableSourceGeometry(project, map)), unionGeometry(blockingGeometry(project, map))), unionGeometry(waterGeometry(project, map))),
    [rectPolygon(0, 0, map.width, map.height)],
  );
  return offsetGeometry(ground, -project.playerExperience.character.radius);
}

/** Index of the navigable piece a point belongs to (or lies within `near` meters of), or -1. */
export function navigableAreaAt(areas: PolygonGeom[], p: Vec2, near = 2): number {
  const inside = areas.findIndex((a) => pointInPolygon(p, a));
  if (inside >= 0) return inside;
  let best = -1;
  let bestD = near;
  areas.forEach((a, i) => {
    for (const ring of [a.outer, ...a.holes]) {
      for (let k = 0; k < ring.length; k++) {
        const d = distanceToSegment(p, ring[k], ring[(k + 1) % ring.length]);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
    }
  });
  return best;
}

/** Entity types the character walks up to (to fight, talk, trade, open or use). */
const VISITED_TYPES = ['monster', 'boss', 'vendor', 'npc', 'treasure-chest', 'portal'];

function isWalkableAt(project: EdenProject, map: GameMap, p: Vec2): boolean {
  if (p.x < 0 || p.y < 0 || p.x > map.width || p.y > map.height) return false;
  if (pointInGeometry(p, blockingGeometry(project, map))) return false;
  if (pointInGeometry(p, waterGeometry(project, map))) return false;
  return pointInGeometry(p, walkableSourceGeometry(project, map));
}

export function validateProject(project: EdenProject, registry: Registry = defaultRegistry): ProjectIssue[] {
  const issues: ProjectIssue[] = [];
  let n = 0;
  const add = (i: Omit<ProjectIssue, 'id'>) => issues.push({ id: `iss_${n++}`, ...i });
  const teamIds = new Set(project.teams.map((t) => t.id));
  const templateIds = new Set(project.templates.map((t) => t.id));
  const catIds = new Set(project.categories.map((c) => c.id));

  for (const t of project.templates) {
    if (!registry.entityType(t.typeId)) add({ severity: 'error', area: 'entities', message: `Template "${t.name}" uses an unknown entity type "${t.typeId}".`, targetId: t.id });
  }
  for (const map of project.maps) {
    const layerIds = new Set(map.layers.map((l) => l.id));
    const walkableArea = geometryArea(walkableSourceGeometry(project, map));
    if (walkableArea <= 0) {
      add({ severity: 'warning', area: 'map', mapId: map.id, message: `Map "${map.name}" has no walkable ground yet.`, fix: 'Paint walkable ground, import a map, or set empty space to walkable.' });
    }
    for (const s of map.shapes) {
      if (!catIds.has(s.categoryId)) add({ severity: 'error', area: 'map', mapId: map.id, targetId: s.id, message: 'A shape uses a category that no longer exists.', fix: 'Assign another category or delete the shape.' });
      if (!layerIds.has(s.layerId)) add({ severity: 'error', area: 'map', mapId: map.id, targetId: s.id, message: 'A shape is on a layer that no longer exists.' });
    }
    const spawns = map.entities.filter((e) => e.typeId === 'player-spawn');
    if (spawns.length === 0) add({ severity: 'warning', area: 'entities', mapId: map.id, message: `Map "${map.name}" has no player spawn.`, fix: 'Place a player spawn so the playtest knows where to start.' });
    for (const e of map.entities) {
      const type = registry.entityType(e.typeId);
      const label = e.name ?? type?.label ?? e.typeId;
      if (!type) {
        add({ severity: 'error', area: 'entities', mapId: map.id, targetId: e.id, message: `"${label}" uses an unknown entity type.` });
        continue;
      }
      if (!layerIds.has(e.layerId)) add({ severity: 'error', area: 'entities', mapId: map.id, targetId: e.id, message: `"${label}" is on a layer that no longer exists.` });
      if (e.templateId && !templateIds.has(e.templateId)) add({ severity: 'error', area: 'entities', mapId: map.id, targetId: e.id, message: `"${label}" uses a template that no longer exists.`, fix: 'Choose another template or detach it.' });
      const values = entityValues(e, project.templates, registry);
      const team = values.team;
      if (type.teamed && typeof team === 'string' && team && !teamIds.has(team)) add({ severity: 'error', area: 'entities', mapId: map.id, targetId: e.id, message: `"${label}" belongs to team "${team}", which does not exist.` });
      if (type.teamed && (team === null || team === undefined) && ['player-spawn', 'minion-spawner', 'turret'].includes(type.id) && project.teams.length > 0) {
        add({ severity: 'warning', area: 'entities', mapId: map.id, targetId: e.id, message: `"${label}" has no team.`, fix: 'Choose a team in its properties.' });
      }
      if (e.position.x < 0 || e.position.y < 0 || e.position.x > map.width || e.position.y > map.height) {
        add({ severity: 'warning', area: 'entities', mapId: map.id, targetId: e.id, message: `"${label}" is outside the map.` });
      } else if (['player-spawn', 'monster', 'boss', 'minion-spawner', 'vendor', 'npc', 'treasure-chest', 'portal'].includes(e.typeId) && walkableArea > 0 && !isWalkableAt(project, map, e.position)) {
        add({ severity: 'warning', area: 'entities', mapId: map.id, targetId: e.id, message: `"${label}" stands on ground that is not walkable (inside a wall, water or empty space).`, fix: 'Move it onto walkable ground.' });
      }
      for (const def of type.properties) {
        const v = values[def.key];
        if (def.type === 'ref' && typeof v === 'string' && v) {
          const exists =
            (def.refKind === 'path' && map.paths.some((p) => p.id === v)) ||
            (def.refKind === 'lootTable' && project.lootTables.some((l) => l.id === v)) ||
            (def.refKind === 'entity' && map.entities.some((x) => x.id === v)) ||
            (def.refKind === 'template' && templateIds.has(v)) ||
            (def.refKind === 'team' && teamIds.has(v)) ||
            (def.refKind === 'zone' && map.zones.some((z) => z.id === v));
          if (!exists && def.refKind !== 'team') add({ severity: 'error', area: 'entities', mapId: map.id, targetId: e.id, message: `"${label}": ${def.label} refers to something that no longer exists.` });
        }
        if (def.type === 'list' && Array.isArray(v) && def.refKind === 'item') {
          for (const item of v) if (!project.items.some((i) => i.id === item)) add({ severity: 'error', area: 'entities', mapId: map.id, targetId: e.id, message: `"${label}" sells an item that no longer exists.` });
        }
      }
      if (e.typeId === 'minion-spawner' && !values.pathId) add({ severity: 'warning', area: 'entities', mapId: map.id, targetId: e.id, message: `"${label}" has no path, so its minions will stand still.`, fix: 'Draw a lane path and choose it in the spawner properties.' });
    }
    // reachability: things the character must walk to should be connected to a player spawn
    const visited = map.entities.filter((e) => VISITED_TYPES.includes(e.typeId));
    if (spawns.length && visited.length && walkableArea > 0) {
      const areas = navigableAreas(project, map);
      const spawnAreas = new Set(spawns.map((sp) => navigableAreaAt(areas, sp.position)).filter((i) => i >= 0));
      if (spawnAreas.size) {
        for (const e of visited) {
          const at = navigableAreaAt(areas, e.position);
          if (at < 0 || spawnAreas.has(at)) continue; // not on walkable ground: reported above
          const label = e.name ?? registry.entityType(e.typeId)?.label ?? e.typeId;
          add({
            severity: 'warning',
            area: 'map',
            mapId: map.id,
            targetId: e.id,
            message: `"${label}" cannot be reached on foot from any player spawn: the walkable ground around it is not connected to theirs.`,
            fix: 'Connect its area with walkable ground (for example a path through the wall or over the water), or move it.',
          });
        }
      }
    }
    for (const p of map.paths) {
      if (p.points.length < 2) add({ severity: 'warning', area: 'map', mapId: map.id, targetId: p.id, message: `Path "${p.name}" needs at least two points.` });
      const blocked = p.points.filter((pt) => walkableArea > 0 && !isWalkableAt(project, map, pt));
      if (blocked.length) add({ severity: 'warning', area: 'map', mapId: map.id, targetId: p.id, message: `${blocked.length} point(s) of path "${p.name}" are not on walkable ground.`, fix: 'Move those points onto walkable ground.' });
    }
    for (const z of map.zones) {
      const zt = registry.zoneType(z.zoneType);
      if (!zt) add({ severity: 'error', area: 'map', mapId: map.id, targetId: z.id, message: `Zone "${z.name}" uses an unknown zone type.` });
      else if (!zt.runtime.unity) add({ severity: 'info', area: 'map', mapId: map.id, targetId: z.id, message: `Zone "${z.name}" (${zt.label}) is stored as data; its behavior is not executable yet.` });
    }
  }
  for (const lt of project.lootTables) {
    for (const e of lt.entries) {
      const ok = e.kind === 'item' ? project.items.some((i) => i.id === e.refId) : project.currencies.some((c) => c.id === e.refId);
      if (!ok) add({ severity: 'error', area: 'data', targetId: lt.id, message: `Loot table "${lt.name}" contains something that no longer exists.` });
      if (e.chance < 0 || e.chance > 1) add({ severity: 'warning', area: 'data', targetId: lt.id, message: `Loot table "${lt.name}" has a chance outside 0-100%.` });
    }
  }
  for (const r of validateRules(project, registry)) {
    add({ severity: r.severity, area: 'rules', targetId: r.ruleId, message: `Rule "${project.rules.find((x) => x.id === r.ruleId)?.name ?? r.ruleId}": ${r.message}` });
  }
  for (const mo of project.modes) {
    if (mo.mapId && !project.maps.some((m) => m.id === mo.mapId)) add({ severity: 'error', area: 'data', targetId: mo.id, message: `Game mode "${mo.name}" uses a map that no longer exists.` });
  }
  return issues;
}

export function entityLabel(e: EntityInstance, registry: Registry = defaultRegistry): string {
  return e.name ?? registry.entityType(e.typeId)?.label ?? e.typeId;
}
