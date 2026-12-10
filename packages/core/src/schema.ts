/**
 * Eden Studio project schema (engine independent).
 *
 * The project document is plain JSON. It is versioned (`schemaVersion`) and migrated forward by
 * `migrateProject` in `serialize.ts`. Everything a developer decides lives here; binary assets
 * (such as the original image of an imported map) are referenced by id and stored next to the
 * document (IndexedDB in the Studio, embedded in portable `.eden.json` files).
 *
 * Coordinate system of map data: meters, x to the right, y downwards (screen convention),
 * origin at the top-left corner of the map. Rotations are degrees clockwise, 0 = facing "north"
 * (towards negative y on screen). The build pipeline converts this to engine coordinates.
 */

export const PROJECT_SCHEMA = 'eden-studio/project';
export const PROJECT_SCHEMA_VERSION = 2;

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type PropertyValue = JsonValue;
export type PropertyBag = Record<string, PropertyValue>;

export type GuidanceLevel = 'minimal' | 'standard' | 'detailed';

export interface Vec2 {
  x: number;
  y: number;
}

/** A closed ring of points (the closing edge is implicit). */
export type Ring = Vec2[];

/** A polygon with optional holes. */
export interface PolygonGeom {
  outer: Ring;
  holes: Ring[];
}

export type Surface = 'walkable' | 'blocking' | 'water' | 'decorative' | 'zone';

/**
 * A semantic category gives meaning to a color on the map: "this green means walkable ground".
 * Area categories produce geometry, entity categories turn regions into placed entities,
 * ignore categories are kept only in the reference image.
 */
export interface SemanticCategory {
  id: string;
  name: string;
  color: string;
  kind: 'area' | 'entity' | 'ignore';
  surface?: Surface;
  /** For entity categories: which entity type a region becomes. */
  entityTypeId?: string;
  /** For zone categories: the zone type created. */
  zoneType?: string;
  /** Category-level properties, e.g. wall height. */
  properties: PropertyBag;
  description?: string;
  builtin?: boolean;
}

export type SymmetryType = 'mirror-x' | 'mirror-y' | 'rotate-180';
export type SymmetryMode = 'off' | 'guided' | 'automatic';

export interface SymmetrySettings {
  type: SymmetryType;
  mode: SymmetryMode;
  /** Symmetry origin in map coordinates. Defaults to the map center. */
  origin: Vec2;
  /** Per-category (or per element kind: 'entity', 'path', 'zone') mode overrides. */
  overrides: Record<string, SymmetryMode>;
  /** Counterpart team mapping, e.g. { blue: 'red', red: 'blue' }. */
  teamMap: Record<string, string>;
  /** Counterpart template mapping, e.g. { tpl_blueTurret: 'tpl_redTurret' }. */
  templateMap: Record<string, string>;
  /** Distance (meters) under which a placement counts as exactly symmetric. */
  tolerance: number;
}

/** Links an element with its symmetric counterpart. Both elements share the groupId. */
export interface SymmetryLink {
  groupId: string;
  role: 'source' | 'counterpart';
  transform: SymmetryType;
  /** Set when the developer placed the counterpart somewhere other than the exact suggestion. */
  deviated?: boolean;
}

export type LayerKind = 'reference' | 'terrain' | 'zones' | 'paths' | 'entities' | 'custom';

export interface MapLayer {
  id: string;
  name: string;
  kind: LayerKind;
  visible: boolean;
  locked: boolean;
  opacity: number;
}

export interface MapShape {
  id: string;
  layerId: string;
  categoryId: string;
  name?: string;
  /** One or more polygons (an erase can split a shape). */
  geometry: PolygonGeom[];
  source: 'drawn' | 'imported' | 'symmetry' | 'fill';
  importRegionId?: string;
  symmetry?: SymmetryLink;
  /** Overrides of category properties for this shape only. */
  properties?: PropertyBag;
}

export interface EntityInstance {
  id: string;
  typeId: string;
  templateId?: string;
  name?: string;
  layerId: string;
  position: Vec2;
  rotation: number;
  scale: number;
  team?: string;
  /** Instance values that differ from the template / type defaults. */
  overrides: PropertyBag;
  source: 'placed' | 'imported' | 'symmetry';
  symmetry?: SymmetryLink;
}

export interface MapPath {
  id: string;
  name: string;
  layerId: string;
  kind: 'lane' | 'patrol' | 'custom';
  team?: string;
  points: Vec2[];
  loop: boolean;
  symmetry?: SymmetryLink;
}

export interface MapZone {
  id: string;
  name: string;
  layerId: string;
  zoneType: string;
  geometry: PolygonGeom[];
  properties: PropertyBag;
  symmetry?: SymmetryLink;
}

export interface MapReferenceImage {
  assetId: string;
  visible: boolean;
  opacity: number;
  /** Placement of the image in map coordinates. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Record of a Smart Map Import, kept so the import is explainable and the source recoverable. */
export interface ImportRecord {
  id: string;
  assetId: string;
  fileName: string;
  importedAt: string;
  imageWidth: number;
  imageHeight: number;
  settings: ImportSettings;
  /** Color cluster id -> category id (or 'ignore'). */
  colorAssignments: Record<string, string>;
  /** Region id -> category id overrides. */
  regionAssignments: Record<string, string>;
  createdShapeIds: string[];
  createdEntityIds: string[];
}

export interface ImportSettings {
  /** Color distance (CIE76 delta E) under which colors are grouped together. */
  tolerance: number;
  /** Long side of the analysis raster in pixels. */
  workingResolution: number;
  /** Regions smaller than this (in analysis pixels) are treated as noise or asked about. */
  minRegionPixels: number;
  /** Number of majority-filter passes used to clean anti-aliasing and compression noise. */
  cleanupPasses: number;
  /** Douglas-Peucker simplification tolerance in analysis pixels. */
  simplify: number;
  /** Chaikin smoothing iterations applied to traced outlines (0 = off). */
  smoothing: number;
  /** Map size (meters) the image is mapped to. */
  mapWidth: number;
  mapHeight: number;
  /**
   * Part of the image that is the map, in source-image pixels (optional; the whole image when absent).
   * Used to leave out a title, legend or margin drawn around the map. The source image itself is kept whole.
   */
  crop?: ImageCrop;
}

export interface ImageCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GameMap {
  id: string;
  name: string;
  /** Size in meters. */
  width: number;
  height: number;
  gridSize: number;
  snapToGrid: boolean;
  /** What empty space (no shape) means. */
  baseSurface: 'void' | 'walkable';
  layers: MapLayer[];
  shapes: MapShape[];
  entities: EntityInstance[];
  paths: MapPath[];
  zones: MapZone[];
  symmetry: SymmetrySettings;
  reference?: MapReferenceImage;
  imports: ImportRecord[];
}

export interface GameMode {
  id: string;
  name: string;
  mapId: string | null;
  description?: string;
  /** Mode-specific property overrides (e.g. respawn multiplier). */
  settings: PropertyBag;
}

export interface EntityTemplate {
  id: string;
  name: string;
  typeId: string;
  team?: string;
  properties: PropertyBag;
  description?: string;
}

export type RuleScope =
  | { level: 'project' }
  | { level: 'mode'; modeId: string }
  | { level: 'map'; mapId: string }
  | { level: 'zone'; zoneId: string }
  | { level: 'entity'; entityId?: string; templateId?: string };

export interface RuleTrigger {
  type: string;
  params: PropertyBag;
}

export interface RuleCondition {
  type: string;
  params: PropertyBag;
  negate?: boolean;
}

export interface RuleAction {
  type: string;
  params: PropertyBag;
}

/** A WHEN -> IF -> THEN rule. Rules are data, never executable code. */
export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  scope: RuleScope;
  trigger: RuleTrigger;
  conditionMode: 'all' | 'any';
  conditions: RuleCondition[];
  actions: RuleAction[];
  /** Id of an inherited (broader-scope) rule that this rule replaces within its scope. */
  overrides?: string;
  notes?: string;
}

export interface CurrencyDef {
  id: string;
  name: string;
  icon?: string;
}

export interface ItemDef {
  id: string;
  name: string;
  rarity: 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
  description?: string;
  /** Stat bonuses while equipped; keys from ITEM_STATS (for example damage, armor, maxHp). */
  stats: PropertyBag;
  price?: number;
  /** Equipment slot (weapon, helm, ...). A hero wears one item per slot; buying another replaces it. */
  slot?: string;
  /** Tier within its slot (1 = first). Used by the "full set before the next tier" shop rule. */
  tier?: number;
  /** Hero level needed to buy it. */
  requiredLevel?: number;
  /** Consumable (for example a potion): goes to the bag and heals over time when used. */
  consumable?: { heal: number; duration: number };
  /** A unique passive effect while equipped. */
  passive?: ItemPassive;
}

export type ItemPassiveKind = 'lifesteal' | 'gold-bonus' | 'low-hp-shield' | 'vision-bonus';

export interface ItemPassive {
  kind: ItemPassiveKind;
  /** lifesteal: % of damage dealt healed; gold-bonus: % extra gold; low-hp-shield: shield HP; vision-bonus: extra metres. */
  amount: number;
  /** low-hp-shield: HP % below which the shield appears. */
  threshold?: number;
  /** low-hp-shield: seconds before it can appear again. */
  cooldown?: number;
}

export interface LootEntry {
  id: string;
  kind: 'item' | 'currency';
  refId: string;
  chance: number;
  min: number;
  max: number;
}

export interface LootTable {
  id: string;
  name: string;
  entries: LootEntry[];
  ownership: 'killer' | 'team' | 'free-for-all';
}

export interface BuffDef {
  id: string;
  name: string;
  /** shopPrice: changes what the unit pays at vendors (e.g. -0.1 = 10% discount). */
  stat: 'moveSpeed' | 'damage' | 'armor' | 'attackSpeed' | 'maxHp' | 'hpRegen' | 'shopPrice';
  /** Multiplier for percentage buffs (e.g. 0.2 = +20%), flat amount otherwise. */
  amount: number;
  mode: 'percent' | 'flat';
  /** Seconds; 0 = lasts until the match ends. */
  duration: number;
  kind: 'buff' | 'debuff';
  /** Applying it again: 'refresh' restarts it (default), 'add' stacks another copy (percentages add up). */
  stacking?: 'refresh' | 'add';
}

export interface TeamDef {
  id: string;
  name: string;
  color: string;
}

export interface PlayerExperienceConfig {
  movement: 'click-to-move' | 'keyboard' | 'undecided';
  moveButton: 'left' | 'right';
  camera: {
    style: 'top-down' | 'isometric' | 'third-person';
    pitch: number;
    yaw: number;
    distance: number;
    fieldOfView: number;
    follow: boolean;
    edgePan: boolean;
    zoomMin: number;
    zoomMax: number;
  };
  character: {
    height: number;
    radius: number;
    moveSpeed: number;
    maxHp: number;
    damage: number;
    attackRange: number;
    attackSpeed: number;
    respawnTime: number;
  };
  configured: boolean;
}

/**
 * Match-wide settings for team games (schema 2). Every value is off or neutral by default, so a project
 * only gets these behaviors when the developer turns them on.
 */
export interface MatchConfig {
  /** Heroes per team. The developer controls one; the others are simple bots in playtests. */
  teamSize: number;
  /** Gold every hero starts with. */
  startingGold: number;
  /** Seconds an enemy hero's hit counts for kill credit and assists. */
  killCreditWindow: number;
  /** Gold for killing an enemy hero (paid directly, no pick-up). */
  heroKillGold: number;
  /** Extra gold for killing a hero: this percentage of the victim's unspent gold. */
  heroKillGoldPercent: number;
  /** Movement speed bonus (percent) while walking away from the own base. 0 = off. */
  awayFromBaseSpeedPercent: number;
  /** Width of the "away from base" arc in degrees, centered on the direction from the base to the map center. */
  awayFromBaseArc: number;
  /** Fog of war: each team only sees what its units and claimed capture points see. */
  visionEnabled: boolean;
  /** How far heroes, minions and turrets see (m). */
  unitVisionRadius: number;
  /** Hero levels: experience needed for each level after the first. 0 = no levels. */
  xpPerLevel: number;
  /** Highest hero level. */
  maxLevel: number;
  /** Hero respawn time scales with level: this many seconds at level 1 ... */
  respawnAtLevel1: number;
  /** ... rising evenly to this many seconds at the highest level. 0 = use the player settings' respawn time. */
  respawnAtMaxLevel: number;
  /** Shop rule: tier X of any gear can only be bought when every gear slot holds tier X-1 or higher. */
  tierRequiresFullSet: boolean;
  /**
   * Which gear tiers the match shop sells. 'all-owned': every tier (testing). 'loadout': only up to the
   * tier the character owns in each slot (for example from an RPG character outside the match).
   */
  shopGearLimit: 'all-owned' | 'loadout';
  /** The test character's loadout, used when shopGearLimit is 'loadout' (a game passes the real one in). */
  loadout: GearLoadout;
}

/** What a character brings into a match: highest owned tier per gear slot and the item worn at the start. */
export interface GearLoadout {
  tiers: Record<string, number>;
  /** Item equipped when the match starts (for example the necklace the character wears); '' = none. */
  startingItemId: string;
}

export type VisualStyle = 'realistic' | 'cel' | 'flat' | 'painterly' | 'stylized';

/** Painterly anime look: soft light bands, coloured shadows, rim light, brush-stroke colour variation, gradient sky. */
export interface PainterlySettings {
  /** 0 = hard band edges, 1 = very soft. */
  bandSoftness: number;
  /** Colour of the shaded side (anime art uses cool blue-violet shadows). */
  shadowTint: string;
  /** Bright edge light where a surface turns away from the camera; 0 = off. */
  rimStrength: number;
  rimColor: string;
  /** How much colour varies across surfaces, like brush strokes; 0 = off. */
  brushStrength: number;
  /** Size of the brush strokes in meters. */
  brushScale: number;
  skyTop: string;
  skyHorizon: string;
}

export interface VisualProfile {
  id: string;
  name: string;
  style: VisualStyle;
  palette: { ground: string; wall: string; water: string; accent: string; decor: string };
  outline: { enabled: boolean; width: number; color: string };
  toonSteps: number;
  lighting: {
    sunPitch: number;
    sunYaw: number;
    sunIntensity: number;
    sunColor: string;
    ambientColor: string;
    ambientIntensity: number;
  };
  shadows: { enabled: boolean; strength: number };
  fog: { enabled: boolean; color: string; density: number };
  saturation: number;
  /** Settings for the painterly (anime cel) style. Optional: older projects use PAINTERLY_DEFAULTS. */
  painterly?: PainterlySettings;
  referenceAssetIds: string[];
  targetPlatforms: string[];
}

export interface AssetMeta {
  id: string;
  name: string;
  mime: string;
  size: number;
  kind: 'image' | 'model' | 'texture' | 'audio' | 'other';
  source: 'upload' | 'import-source' | 'unity' | 'external';
  license?: string;
  createdAt: string;
}

export interface SystemDecision {
  status: 'enabled' | 'declined';
  decidedAt: string;
}

export type AnswerValue = string | string[] | number | boolean | { custom: string } | 'undecided';

export interface EdenProject {
  schema: typeof PROJECT_SCHEMA;
  schemaVersion: number;
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  /** Incremented on every saved change. */
  revision: number;
  settings: {
    guidanceLevel: GuidanceLevel;
    showDemos: boolean;
  };
  answers: Record<string, AnswerValue>;
  systems: Record<string, SystemDecision>;
  playerExperience: PlayerExperienceConfig;
  match: MatchConfig;
  modes: GameMode[];
  maps: GameMap[];
  categories: SemanticCategory[];
  templates: EntityTemplate[];
  rules: Rule[];
  currencies: CurrencyDef[];
  items: ItemDef[];
  lootTables: LootTable[];
  buffs: BuffDef[];
  teams: TeamDef[];
  visualProfiles: VisualProfile[];
  activeVisualProfileId: string | null;
  assets: AssetMeta[];
  journey: { visited: string[]; completed: string[] };
}
