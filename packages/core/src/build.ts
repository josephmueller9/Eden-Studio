/**
 * Build pipeline: compiles a map of an Eden Studio project into an engine-ready, engine-neutral
 * "build manifest" (format `eden-build`, version 1).
 *
 * The manifest is the contract between Eden Studio and runtimes (the Unity bridge and the
 * browser simulation). It contains triangulated meshes, placed entities with fully resolved
 * properties, paths, zones and compiled rules. It is designed to be readable by Unity's
 * JsonUtility: only arrays of plain records, no dictionaries, no polymorphism.
 *
 * Engine coordinates: meters, Y up. A map point (x, y) maps to (X = x, Y = 0, Z = mapHeight - y),
 * so north (up on the blueprint) is +Z. Yaw is degrees clockwise seen from above, 0 = +Z.
 * Triangles are wound clockwise when seen from their front side (Unity convention).
 */
import { hashString } from './ids.js';
import {
  differenceGeometry,
  geometryArea,
  intersectGeometry,
  offsetGeometry,
  pointInGeometry,
  rectPolygon,
  triangulateGeometry,
  unionGeometry,
} from './geometry.js';
import type { EdenProject, GameMap, PolygonGeom, PropertyBag, PropertyValue, Ring, Rule, Vec2 } from './schema.js';
import { defaultRegistry, type Registry } from './registry.js';
import { entityValues, numberValue } from './entities.js';
import { ruleRuntimeSupport, scopeRank } from './rules.js';
import { defaultMatch, defaultVisualProfile, PAINTERLY_DEFAULTS } from './defaults.js';
import { validateProject } from './validation.js';

export const BUILD_FORMAT = 'eden-build';
export const BUILD_FORMAT_VERSION = 1;

export interface BuildPoint {
  x: number;
  y: number;
  z: number;
}

export interface BuildProp {
  key: string;
  type: 'number' | 'string' | 'bool' | 'list' | 'null';
  num: number;
  str: string;
  bool: boolean;
  list: string[];
}

export interface BuildMesh {
  id: string;
  name: string;
  kind: 'ground' | 'wall' | 'water' | 'decor';
  categoryId: string;
  color: string;
  height: number;
  collider: boolean;
  walkable: boolean;
  /** Flat XYZ triples in engine coordinates. */
  vertices: number[];
  triangles: number[];
  hash: string;
}

export interface BuildEntity {
  id: string;
  typeId: string;
  templateId: string;
  name: string;
  team: string;
  position: BuildPoint;
  yaw: number;
  scale: number;
  radius: number;
  blocking: boolean;
  runtimeSupported: boolean;
  props: BuildProp[];
  hash: string;
}

export interface BuildPath {
  id: string;
  name: string;
  team: string;
  kind: string;
  loop: boolean;
  points: BuildPoint[];
  hash: string;
}

export interface BuildRing {
  points: BuildPoint[];
}

export interface BuildZone {
  id: string;
  name: string;
  zoneType: string;
  runtimeSupported: boolean;
  outlines: BuildRing[];
  vertices: number[];
  triangles: number[];
  center: BuildPoint;
  props: BuildProp[];
  hash: string;
}

export interface BuildCondition {
  type: string;
  /** Plain-language label from the registry (runtimes use it in explanations). */
  label: string;
  negate: boolean;
  props: BuildProp[];
}

export interface BuildAction {
  type: string;
  props: BuildProp[];
}

export interface BuildRule {
  id: string;
  name: string;
  scopeLevel: string;
  scopeId: string;
  scopeTemplateId: string;
  triggerType: string;
  triggerProps: BuildProp[];
  conditionMode: 'all' | 'any';
  conditions: BuildCondition[];
  actions: BuildAction[];
  /** Ids of more specific rules that replace this rule inside their own scope. */
  overriddenBy: string[];
  supported: boolean;
  unsupportedReason: string;
}

export interface BuildPlayer {
  movement: string;
  moveButton: string;
  cameraStyle: string;
  cameraPitch: number;
  cameraYaw: number;
  cameraDistance: number;
  cameraFov: number;
  cameraFollow: boolean;
  cameraEdgePan: boolean;
  zoomMin: number;
  zoomMax: number;
  height: number;
  radius: number;
  moveSpeed: number;
  maxHp: number;
  damage: number;
  attackRange: number;
  attackSpeed: number;
  respawnTime: number;
}

/** Match-wide team-game settings (see MatchConfig). */
export interface BuildMatch {
  teamSize: number;
  startingGold: number;
  killCreditWindow: number;
  heroKillGold: number;
  heroKillGoldPercent: number;
  awayFromBaseSpeedPercent: number;
  awayFromBaseArc: number;
  visionEnabled: boolean;
  unitVisionRadius: number;
  xpPerLevel: number;
  maxLevel: number;
  respawnAtLevel1: number;
  respawnAtMaxLevel: number;
  tierRequiresFullSet: boolean;
  /** 'all-owned' | 'loadout' */
  shopGearLimit: string;
  /** Loadout: highest owned tier per gear slot (key = slot, value = tier). */
  loadoutTiers: BuildItemStat[];
  loadoutStartingItemId: string;
}

export interface BuildVisual {
  name: string;
  style: string;
  styleSupported: boolean;
  ground: string;
  wall: string;
  water: string;
  accent: string;
  decor: string;
  outlineEnabled: boolean;
  outlineWidth: number;
  outlineColor: string;
  toonSteps: number;
  sunPitch: number;
  sunYaw: number;
  sunIntensity: number;
  sunColor: string;
  ambientColor: string;
  ambientIntensity: number;
  shadowsEnabled: boolean;
  shadowStrength: number;
  fogEnabled: boolean;
  fogColor: string;
  /** Painterly style (flattened from PainterlySettings; always present so Unity's JsonUtility can read it). */
  bandSoftness: number;
  shadowTint: string;
  rimStrength: number;
  rimColor: string;
  brushStrength: number;
  brushScale: number;
  skyTop: string;
  skyHorizon: string;
  fogDensity: number;
  saturation: number;
}

export interface BuildTeam {
  id: string;
  name: string;
  color: string;
}

export interface BuildNamed {
  id: string;
  name: string;
}

export interface BuildItemStat {
  key: string;
  value: number;
}

export interface BuildItem {
  id: string;
  name: string;
  rarity: string;
  price: number;
  /** '' = not equipment. */
  slot: string;
  /** 0 = no tier. */
  tier: number;
  requiredLevel: number;
  stats: BuildItemStat[];
  /** Consumable: total HP healed over healDuration seconds when used (0 = not consumable). */
  heal: number;
  healDuration: number;
  /** '' = none; otherwise an ItemPassiveKind. */
  passive: string;
  passiveAmount: number;
  passiveThreshold: number;
  passiveCooldown: number;
}

export interface BuildLootEntry {
  kind: string;
  refId: string;
  chance: number;
  min: number;
  max: number;
}

export interface BuildLootTable {
  id: string;
  name: string;
  ownership: string;
  entries: BuildLootEntry[];
}

export interface BuildBuff {
  id: string;
  name: string;
  stat: string;
  amount: number;
  mode: string;
  duration: number;
  kind: string;
  stacking: string;
}

export interface BuildManifest {
  format: typeof BUILD_FORMAT;
  formatVersion: number;
  generator: string;
  projectId: string;
  projectName: string;
  projectRevision: number;
  mapId: string;
  mapName: string;
  generatedAt: string;
  contentHash: string;
  mapWidth: number;
  mapHeight: number;
  coordinateNote: string;
  meshes: BuildMesh[];
  entities: BuildEntity[];
  paths: BuildPath[];
  zones: BuildZone[];
  rules: BuildRule[];
  player: BuildPlayer;
  match: BuildMatch;
  visual: BuildVisual;
  teams: BuildTeam[];
  currencies: BuildNamed[];
  items: BuildItem[];
  lootTables: BuildLootTable[];
  buffs: BuildBuff[];
  agentRadius: number;
  agentHeight: number;
  walkableArea: number;
  /**
   * Walkable ground shrunk by the agent radius, as closed rings in engine space (even-odd fill).
   * Every runtime rasterizes these same rings so grid navigation is identical everywhere.
   */
  navigable: BuildRing[];
  warnings: string[];
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

export function toEngine(p: Vec2, mapHeight: number, y = 0): BuildPoint {
  return { x: r3(p.x), y: r3(y), z: r3(mapHeight - p.y) };
}

export function fromEngine(p: { x: number; z: number }, mapHeight: number): Vec2 {
  return { x: p.x, y: mapHeight - p.z };
}

export function toProp(key: string, v: PropertyValue): BuildProp {
  const base: BuildProp = { key, type: 'null', num: 0, str: '', bool: false, list: [] };
  if (typeof v === 'number') return { ...base, type: 'number', num: v };
  if (typeof v === 'string') return { ...base, type: 'string', str: v };
  if (typeof v === 'boolean') return { ...base, type: 'bool', bool: v };
  if (Array.isArray(v)) return { ...base, type: 'list', list: v.map((x) => String(x)) };
  if (v && typeof v === 'object') return { ...base, type: 'string', str: JSON.stringify(v) };
  return base;
}

export function toProps(bag: PropertyBag): BuildProp[] {
  return Object.keys(bag)
    .sort()
    .map((k) => toProp(k, bag[k]));
}

export function propValue(props: BuildProp[], key: string): PropertyValue | undefined {
  const p = props.find((x) => x.key === key);
  if (!p) return undefined;
  switch (p.type) {
    case 'number':
      return p.num;
    case 'string':
      return p.str;
    case 'bool':
      return p.bool;
    case 'list':
      return p.list;
    default:
      return null;
  }
}

/** Flat mesh (top surface) at height y from polygons. */
function flatMesh(geoms: PolygonGeom[], mapHeight: number, y: number): { vertices: number[]; triangles: number[] } {
  const t = triangulateGeometry(geoms);
  const vertices: number[] = [];
  for (let i = 0; i < t.vertices.length; i += 2) {
    const p = toEngine({ x: t.vertices[i], y: t.vertices[i + 1] }, mapHeight, y);
    vertices.push(p.x, p.y, p.z);
  }
  // positive shoelace in map space == clockwise from above in engine space (see module doc)
  return { vertices, triangles: [...t.indices] };
}

/** Extruded prism (walls): top cap + side quads with outward-facing triangles. */
function extrudedMesh(geoms: PolygonGeom[], mapHeight: number, height: number): { vertices: number[]; triangles: number[] } {
  const top = flatMesh(geoms, mapHeight, height);
  const vertices = [...top.vertices];
  const triangles = [...top.triangles];
  const addSide = (ring: Ring, poly: PolygonGeom) => {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 1e-6) continue;
      const base = vertices.length / 3;
      const A0 = toEngine(a, mapHeight, 0);
      const B0 = toEngine(b, mapHeight, 0);
      const A1 = toEngine(a, mapHeight, height);
      const B1 = toEngine(b, mapHeight, height);
      vertices.push(A0.x, A0.y, A0.z, B0.x, B0.y, B0.z, B1.x, B1.y, B1.z, A1.x, A1.y, A1.z);
      // candidate winding: (A0, A1, B1) and (A0, B1, B0)
      const ux = A1.x - A0.x,
        uy = A1.y - A0.y,
        uz = A1.z - A0.z;
      const vx = B1.x - A0.x,
        vy = B1.y - A0.y,
        vz = B1.z - A0.z;
      const nx = uy * vz - uz * vy;
      const nz = ux * vy - uy * vx;
      // probe a point just in front of the face (normal direction) in map space
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const nlen = Math.hypot(nx, nz) || 1;
      const probe = { x: mid.x + (nx / nlen) * 0.01, y: mid.y - (nz / nlen) * 0.01 };
      const pointsInward = pointInGeometry(probe, [poly]);
      if (!pointsInward) triangles.push(base, base + 3, base + 2, base, base + 2, base + 1);
      else triangles.push(base, base + 2, base + 3, base, base + 1, base + 2);
    }
  };
  for (const g of geoms) {
    addSide(g.outer, g);
    for (const h of g.holes) addSide(h, g);
  }
  return { vertices, triangles };
}

function hashOf(value: unknown): string {
  return hashString(JSON.stringify(value));
}

export interface BuildOptions {
  registry?: Registry;
  now?: Date;
}

/** Compile one map of the project into a build manifest. */
export function buildManifest(project: EdenProject, mapId: string, options: BuildOptions = {}): BuildManifest {
  const registry = options.registry ?? defaultRegistry;
  const map = project.maps.find((m) => m.id === mapId);
  if (!map) throw new Error(`Map ${mapId} not found.`);
  const H = map.height;
  const cats = new Map(project.categories.map((c) => [c.id, c]));
  const bounds = [rectPolygon(0, 0, map.width, map.height)];
  const warnings: string[] = [];

  const shapesOf = (surface: string) => map.shapes.filter((s) => cats.get(s.categoryId)?.surface === surface);
  const blockingShapes = shapesOf('blocking');
  const waterShapes = shapesOf('water');
  const walkableShapes = shapesOf('walkable');
  const decorShapes = shapesOf('decorative');

  const blockingAll = unionGeometry(blockingShapes.flatMap((s) => s.geometry));
  const waterAll = unionGeometry(waterShapes.flatMap((s) => s.geometry));
  const walkSources: PolygonGeom[] = walkableShapes.flatMap((s) => s.geometry);
  for (const z of map.zones) if (z.properties.providesGround) walkSources.push(...z.geometry);
  if (map.baseSurface === 'walkable') walkSources.push(...bounds);
  const ground = intersectGeometry(differenceGeometry(differenceGeometry(unionGeometry(walkSources), blockingAll), waterAll), bounds);
  const walkableArea = geometryArea(ground);
  if (walkableArea <= 0) warnings.push('The map has no walkable ground; nothing can move.');

  const palette = project.visualProfiles.find((v) => v.id === project.activeVisualProfileId)?.palette ?? defaultVisualProfile().palette;
  const meshes: BuildMesh[] = [];
  if (ground.length) {
    const m = flatMesh(ground, H, 0);
    meshes.push({ id: 'ground', name: 'Ground', kind: 'ground', categoryId: 'ground', color: palette.ground, height: 0, collider: true, walkable: true, ...m, hash: hashOf(m) });
  }
  for (const s of blockingShapes) {
    const g = intersectGeometry(s.geometry, bounds);
    if (!g.length) continue;
    const cat = cats.get(s.categoryId)!;
    const height = numberValue(s.properties?.height ?? cat.properties.height, 3);
    const m = extrudedMesh(g, H, height);
    meshes.push({ id: s.id, name: s.name ?? cat.name, kind: 'wall', categoryId: cat.id, color: cat.color, height, collider: true, walkable: false, ...m, hash: hashOf([m, cat.color]) });
  }
  for (const s of waterShapes) {
    const g = intersectGeometry(differenceGeometry(s.geometry, blockingAll), bounds);
    if (!g.length) continue;
    const cat = cats.get(s.categoryId)!;
    const m = flatMesh(g, H, -0.25);
    meshes.push({ id: s.id, name: s.name ?? cat.name, kind: 'water', categoryId: cat.id, color: palette.water, height: -0.25, collider: false, walkable: false, ...m, hash: hashOf([m, palette.water]) });
  }
  for (const s of decorShapes) {
    const g = intersectGeometry(s.geometry, bounds);
    if (!g.length) continue;
    const cat = cats.get(s.categoryId)!;
    const m = flatMesh(g, H, 0.02);
    meshes.push({ id: s.id, name: s.name ?? cat.name, kind: 'decor', categoryId: cat.id, color: cat.color, height: 0.02, collider: false, walkable: false, ...m, hash: hashOf([m, cat.color]) });
  }

  const entities: BuildEntity[] = map.entities.map((e) => {
    const type = registry.entityType(e.typeId);
    const values = entityValues(e, project.templates, registry);
    const team = typeof values.team === 'string' ? values.team : '';
    delete values.team;
    const footprint = numberValue(values.footprint, type?.radius ?? 1);
    const blocking =
      e.typeId === 'structure' || e.typeId === 'turret' || (e.typeId === 'environment-object' && values.blocking !== false);
    const radius = e.typeId === 'structure' || e.typeId === 'environment-object' ? footprint : type?.radius ?? 1;
    const be: Omit<BuildEntity, 'hash'> = {
      id: e.id,
      typeId: e.typeId,
      templateId: e.templateId ?? '',
      name: e.name ?? type?.label ?? e.typeId,
      team,
      position: toEngine(e.position, H),
      yaw: r3(e.rotation),
      scale: e.scale,
      radius: r3(radius * e.scale),
      blocking,
      runtimeSupported: !!type?.runtime.unity,
      props: toProps(values),
    };
    return { ...be, hash: hashOf(be) };
  });

  const paths: BuildPath[] = map.paths.map((p) => {
    const bp: Omit<BuildPath, 'hash'> = { id: p.id, name: p.name, team: p.team ?? '', kind: p.kind, loop: p.loop, points: p.points.map((pt) => toEngine(pt, H)) };
    return { ...bp, hash: hashOf(bp) };
  });

  const zones: BuildZone[] = map.zones.map((z) => {
    const zt = registry.zoneType(z.zoneType);
    const m = flatMesh(z.geometry, H, 0.03);
    let cx = 0;
    let cy = 0;
    let n = 0;
    for (const g of z.geometry) for (const p of g.outer) {
      cx += p.x;
      cy += p.y;
      n++;
    }
    const bz: Omit<BuildZone, 'hash'> = {
      id: z.id,
      name: z.name,
      zoneType: z.zoneType,
      runtimeSupported: !!zt?.runtime.unity,
      outlines: z.geometry.map((g) => ({ points: g.outer.map((p) => toEngine(p, H, 0.03)) })),
      vertices: m.vertices,
      triangles: m.triangles,
      center: toEngine({ x: n ? cx / n : 0, y: n ? cy / n : 0 }, H),
      props: toProps(z.properties),
    };
    return { ...bz, hash: hashOf(bz) };
  });

  const rules = compileRules(project, map, registry);

  const pe = project.playerExperience;
  const player: BuildPlayer = {
    movement: pe.movement === 'undecided' ? 'click-to-move' : pe.movement,
    moveButton: pe.moveButton,
    cameraStyle: pe.camera.style,
    cameraPitch: pe.camera.pitch,
    cameraYaw: pe.camera.yaw,
    cameraDistance: pe.camera.distance,
    cameraFov: pe.camera.fieldOfView,
    cameraFollow: pe.camera.follow,
    cameraEdgePan: pe.camera.edgePan,
    zoomMin: pe.camera.zoomMin,
    zoomMax: pe.camera.zoomMax,
    ...pe.character,
  };
  if (!pe.configured) warnings.push('Movement and camera have not been configured; defaults are used.');

  const vp = project.visualProfiles.find((v) => v.id === project.activeVisualProfileId) ?? defaultVisualProfile();
  const visual: BuildVisual = {
    name: vp.name,
    style: vp.style,
    styleSupported: vp.style === 'realistic' || vp.style === 'cel' || vp.style === 'flat' || vp.style === 'painterly',
    ...vp.palette,
    outlineEnabled: vp.outline.enabled,
    outlineWidth: vp.outline.width,
    outlineColor: vp.outline.color,
    toonSteps: vp.toonSteps,
    ...vp.lighting,
    shadowsEnabled: vp.shadows.enabled,
    shadowStrength: vp.shadows.strength,
    fogEnabled: vp.fog.enabled,
    fogColor: vp.fog.color,
    fogDensity: vp.fog.density,
    saturation: vp.saturation,
    ...PAINTERLY_DEFAULTS,
    ...vp.painterly,
  };
  if (!visual.styleSupported) warnings.push(`The "${vp.style}" style is planned; the generated scene uses realistic shading instead.`);

  for (const issue of validateProject(project, registry)) {
    if (issue.severity !== 'info' && (!issue.mapId || issue.mapId === map.id) && issue.area !== 'data') warnings.push(issue.message);
  }

  const manifest: BuildManifest = {
    format: BUILD_FORMAT,
    formatVersion: BUILD_FORMAT_VERSION,
    generator: 'Eden Studio 0.1.0',
    projectId: project.id,
    projectName: project.name,
    projectRevision: project.revision,
    mapId: map.id,
    mapName: map.name,
    generatedAt: (options.now ?? new Date()).toISOString(),
    contentHash: '',
    mapWidth: map.width,
    mapHeight: map.height,
    coordinateNote: 'Meters, Y up. Map (x, y) -> engine (x, 0, mapHeight - y). Yaw: degrees clockwise from +Z.',
    meshes,
    entities,
    paths,
    zones,
    rules,
    player,
    match: buildMatch(project),
    visual,
    teams: project.teams.map((t) => ({ ...t })),
    currencies: project.currencies.map((c) => ({ id: c.id, name: c.name })),
    items: project.items.map((i) => ({
      id: i.id,
      name: i.name,
      rarity: i.rarity,
      price: i.price ?? 0,
      slot: i.slot ?? '',
      tier: i.tier ?? 0,
      requiredLevel: i.requiredLevel ?? 0,
      stats: Object.entries(i.stats ?? {})
        .filter(([, v]) => typeof v === 'number' && Number.isFinite(v))
        .map(([key, value]) => ({ key, value: value as number })),
      heal: i.consumable?.heal ?? 0,
      healDuration: i.consumable?.duration ?? 0,
      passive: i.passive?.kind ?? '',
      passiveAmount: i.passive?.amount ?? 0,
      passiveThreshold: i.passive?.threshold ?? 30,
      passiveCooldown: i.passive?.cooldown ?? 60,
    })),
    lootTables: project.lootTables.map((l) => ({ id: l.id, name: l.name, ownership: l.ownership, entries: l.entries.map((e) => ({ kind: e.kind, refId: e.refId, chance: e.chance, min: e.min, max: e.max })) })),
    buffs: project.buffs.map((b) => ({ ...b, stacking: b.stacking ?? 'refresh' })),
    agentRadius: pe.character.radius,
    agentHeight: pe.character.height,
    walkableArea: r3(walkableArea),
    navigable: offsetGeometry(ground, -pe.character.radius).flatMap((g) => [g.outer, ...g.holes]).map((ring) => ({ points: ring.map((p) => toEngine(p, H, 0)) })),
    warnings,
  };
  const { generatedAt: _g, contentHash: _c, ...hashable } = manifest;
  manifest.contentHash = hashOf(hashable);
  return manifest;
}

function compileRules(project: EdenProject, map: GameMap, registry: Registry): BuildRule[] {
  const entityIds = new Set(map.entities.map((e) => e.id));
  const templateIds = new Set(map.entities.map((e) => e.templateId).filter(Boolean) as string[]);
  const zoneIds = new Set(map.zones.map((z) => z.id));
  const modeIds = new Set(project.modes.filter((m) => m.mapId === map.id).map((m) => m.id));
  const relevant = (r: Rule) => {
    const s = r.scope;
    switch (s.level) {
      case 'project':
        return true;
      case 'mode':
        return modeIds.has(s.modeId);
      case 'map':
        return s.mapId === map.id;
      case 'zone':
        return zoneIds.has(s.zoneId);
      case 'entity':
        return (!!s.entityId && entityIds.has(s.entityId)) || (!!s.templateId && templateIds.has(s.templateId));
    }
  };
  const rules = project.rules.filter((r) => r.enabled && relevant(r));
  return rules.map((r) => {
    const support = ruleRuntimeSupport(r, 'unity', registry);
    const s = r.scope;
    return {
      id: r.id,
      name: r.name,
      scopeLevel: s.level,
      scopeId: s.level === 'mode' ? s.modeId : s.level === 'map' ? s.mapId : s.level === 'zone' ? s.zoneId : s.level === 'entity' ? s.entityId ?? '' : '',
      scopeTemplateId: s.level === 'entity' ? s.templateId ?? '' : '',
      triggerType: r.trigger.type,
      triggerProps: toProps(r.trigger.params),
      conditionMode: r.conditionMode,
      conditions: r.conditions.map((c) => ({ type: c.type, label: registry.condition(c.type)?.label ?? c.type, negate: !!c.negate, props: toProps(c.params) })),
      actions: r.actions.map((a) => ({ type: a.type, props: toProps(a.params) })),
      overriddenBy: rules.filter((o) => o.overrides === r.id && scopeRank(o.scope) > scopeRank(r.scope)).map((o) => o.id),
      supported: support.supported,
      unsupportedReason: support.supported ? '' : `Not executable yet: ${support.unsupported.join(', ')}`,
    };
  });
}

/** Walkable area shrunk by the agent radius (used for navigation grids), as even-odd rings. */
export function navigableGeometry(manifest: BuildManifest): PolygonGeom[] {
  if (manifest.navigable) {
    return manifest.navigable.map((ring) => ({ outer: ring.points.map((p) => fromEngine(p, manifest.mapHeight)), holes: [] }));
  }
  // manifests from before the navigable rings existed: rebuild from the ground triangles
  const ground = manifest.meshes.find((m) => m.kind === 'ground');
  if (!ground) return [];
  const tris: PolygonGeom[] = [];
  for (let i = 0; i < ground.triangles.length; i += 3) {
    const pts = [0, 1, 2].map((k) => {
      const vi = ground.triangles[i + k] * 3;
      return fromEngine({ x: ground.vertices[vi], z: ground.vertices[vi + 2] }, manifest.mapHeight);
    });
    tris.push({ outer: pts, holes: [] });
  }
  const area = unionGeometry(tris);
  return offsetGeometry(area, -manifest.agentRadius);
}

function buildMatch(project: EdenProject): BuildMatch {
  const { loadout, ...m } = { ...defaultMatch(), ...(project.match ?? {}) };
  const lo = loadout ?? { tiers: {}, startingItemId: '' };
  return {
    ...m,
    shopGearLimit: m.shopGearLimit ?? 'all-owned',
    loadoutTiers: Object.entries(lo.tiers ?? {}).map(([key, value]) => ({ key, value })),
    loadoutStartingItemId: lo.startingItemId ?? '',
  };
}
