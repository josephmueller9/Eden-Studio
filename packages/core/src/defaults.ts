import { createId } from './ids.js';
import {
  type PainterlySettings,
  PROJECT_SCHEMA,
  PROJECT_SCHEMA_VERSION,
  type EdenProject,
  type GameMap,
  type MapLayer,
  type MatchConfig,
  type PlayerExperienceConfig,
  type SemanticCategory,
  type SymmetrySettings,
  type VisualProfile,
  type TeamDef,
  type CurrencyDef,
} from './schema.js';

/**
 * Default semantic categories. These are a toolkit palette (what colors *can* mean), not
 * gameplay mechanics: they add nothing to a game until the developer paints or imports with them.
 * All of them are editable and removable, and custom categories can be added.
 */
export function defaultCategories(): SemanticCategory[] {
  const c = (
    id: string,
    name: string,
    color: string,
    kind: SemanticCategory['kind'],
    extra: Partial<SemanticCategory> = {},
  ): SemanticCategory => ({ id, name, color, kind, properties: {}, builtin: true, ...extra });
  return [
    c('cat_walkable', 'Walkable ground', '#8fcf7a', 'area', {
      surface: 'walkable',
      description: 'Where characters can walk.',
    }),
    c('cat_road', 'Road', '#d9c27a', 'area', { surface: 'walkable', description: 'Walkable path with a road look.' }),
    c('cat_wall', 'Wall', '#3b3b3b', 'area', {
      surface: 'blocking',
      properties: { height: 3 },
      description: 'Blocks movement and sight lines.',
    }),
    c('cat_trees', 'Trees / cliffs', '#2f6b2f', 'area', {
      surface: 'blocking',
      properties: { height: 5 },
      description: 'Dense trees or cliffs that block movement.',
    }),
    c('cat_water', 'Water', '#4a90d9', 'area', { surface: 'water', description: 'Not walkable. Rendered as water.' }),
    c('cat_grove', 'Grove / brush', '#5fae4f', 'area', {
      surface: 'zone',
      zoneType: 'grove',
      description: 'Walkable brush that will hide units (vision is planned).',
    }),
    c('cat_safe', 'Safe zone', '#b6f0b0', 'area', { surface: 'zone', zoneType: 'safe', description: 'Players inside cannot be hurt.' }),
    c('cat_decor', 'Decoration', '#c9a7e8', 'area', { surface: 'decorative', description: 'Visual only, no gameplay effect.' }),
    c('cat_structure', 'Structure', '#7a7a9a', 'entity', { entityTypeId: 'structure', description: 'Each region becomes a structure.' }),
    c('cat_turret', 'Turret', '#5c7cfa', 'entity', { entityTypeId: 'turret', description: 'Each region becomes a turret.' }),
    c('cat_camp', 'Monster camp', '#e8590c', 'entity', { entityTypeId: 'monster', description: 'Each region becomes a monster spawn.' }),
    c('cat_objective', 'Objective', '#d6336c', 'entity', { entityTypeId: 'objective', description: 'Each region becomes an objective.' }),
    c('cat_spawn', 'Player spawn', '#2f9e44', 'entity', { entityTypeId: 'player-spawn', description: 'Each region becomes a player spawn.' }),
    c('cat_ignore', 'Ignore (keep in reference only)', '#ffffff', 'ignore', { description: 'Not converted. Stays visible in the original image.' }),
  ];
}

export function defaultLayers(): MapLayer[] {
  const l = (kind: MapLayer['kind'], name: string, opacity = 1): MapLayer => ({
    id: createId('lyr'),
    name,
    kind,
    visible: true,
    locked: false,
    opacity,
  });
  return [
    l('reference', 'Original image', 0.5),
    l('terrain', 'Terrain'),
    l('zones', 'Zones', 0.6),
    l('paths', 'Paths'),
    l('entities', 'Entities'),
  ];
}

export function defaultSymmetry(width: number, height: number): SymmetrySettings {
  return {
    type: 'rotate-180',
    mode: 'off',
    origin: { x: width / 2, y: height / 2 },
    overrides: {},
    teamMap: {},
    templateMap: {},
    tolerance: 0.05,
  };
}

export function createMap(name: string, width = 120, height = 120): GameMap {
  return {
    id: createId('map'),
    name,
    width,
    height,
    gridSize: 1,
    snapToGrid: false,
    baseSurface: 'void',
    layers: defaultLayers(),
    shapes: [],
    entities: [],
    paths: [],
    zones: [],
    symmetry: defaultSymmetry(width, height),
    imports: [],
  };
}

export function defaultPlayerExperience(): PlayerExperienceConfig {
  return {
    movement: 'undecided',
    moveButton: 'right',
    camera: {
      style: 'top-down',
      pitch: 56,
      yaw: 0,
      distance: 22,
      fieldOfView: 40,
      follow: true,
      edgePan: false,
      zoomMin: 12,
      zoomMax: 34,
    },
    character: {
      height: 1.8,
      radius: 0.45,
      moveSpeed: 5,
      maxHp: 600,
      damage: 45,
      attackRange: 2.2,
      attackSpeed: 1,
      respawnTime: 8,
    },
    configured: false,
  };
}

export function defaultMatch(): MatchConfig {
  return {
    teamSize: 1,
    startingGold: 0,
    killCreditWindow: 10,
    heroKillGold: 0,
    heroKillGoldPercent: 0,
    awayFromBaseSpeedPercent: 0,
    awayFromBaseArc: 178,
    visionEnabled: false,
    unitVisionRadius: 12,
    xpPerLevel: 0,
    maxLevel: 20,
    respawnAtLevel1: 5,
    respawnAtMaxLevel: 0,
    tierRequiresFullSet: false,
    shopGearLimit: 'all-owned',
    loadout: { tiers: {}, startingItemId: '' },
  };
}

export const PAINTERLY_DEFAULTS: PainterlySettings = {
  bandSoftness: 0.25,
  shadowTint: '#7b84c9',
  rimStrength: 0.35,
  rimColor: '#fff6e0',
  brushStrength: 0.22,
  brushScale: 2.5,
  skyTop: '#4f9be6',
  skyHorizon: '#fbe9c8',
};

/** A ready-made painterly anime starting point (lush greens, warm light, soft blue shadows). The developer can change every value. */
export function painterlyAnimeProfile(name = 'Painterly anime'): VisualProfile {
  const p = defaultVisualProfile(name);
  return {
    ...p,
    style: 'painterly',
    palette: { ground: '#86c25e', wall: '#b9a58a', water: '#47b4e0', accent: '#ffcf5a', decor: '#f29fc1' },
    outline: { enabled: true, width: 0.06, color: '#3a2e40' },
    toonSteps: 3,
    lighting: { sunPitch: 48, sunYaw: 35, sunIntensity: 1.15, sunColor: '#fff1d6', ambientColor: '#a9c4ef', ambientIntensity: 0.9 },
    shadows: { enabled: true, strength: 0.55 },
    fog: { enabled: true, color: '#d9e8f5', density: 0.003 },
    saturation: 1.15,
    painterly: { ...PAINTERLY_DEFAULTS },
  };
}

export function defaultVisualProfile(name = 'Default look'): VisualProfile {
  return {
    id: createId('vis'),
    name,
    style: 'realistic',
    palette: { ground: '#7fae5b', wall: '#6b6257', water: '#3f7fc4', accent: '#e8b13a', decor: '#b69ad6' },
    outline: { enabled: false, width: 0.02, color: '#1b1b1b' },
    toonSteps: 3,
    lighting: {
      sunPitch: 50,
      sunYaw: 35,
      sunIntensity: 1.1,
      sunColor: '#fff4e0',
      ambientColor: '#8fa3bf',
      ambientIntensity: 1,
    },
    shadows: { enabled: true, strength: 0.8 },
    fog: { enabled: false, color: '#c8d4e0', density: 0.004 },
    saturation: 1,
    referenceAssetIds: [],
    targetPlatforms: ['windows'],
  };
}

export function defaultTeams(): TeamDef[] {
  return [
    { id: 'blue', name: 'Blue', color: '#3b82f6' },
    { id: 'red', name: 'Red', color: '#ef4444' },
  ];
}

export function defaultCurrencies(): CurrencyDef[] {
  return [{ id: 'gold', name: 'Gold', icon: 'coin' }];
}

/**
 * A new project is empty: no maps, no entities, no rules, no teams, no currencies.
 * Systems are only added after the developer approves them in the guided questions.
 */
export function createProject(name: string, now = new Date()): EdenProject {
  const ts = now.toISOString();
  return {
    schema: PROJECT_SCHEMA,
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id: createId('prj'),
    name,
    createdAt: ts,
    updatedAt: ts,
    revision: 0,
    settings: { guidanceLevel: 'standard', showDemos: true },
    answers: {},
    systems: {},
    playerExperience: defaultPlayerExperience(),
    match: defaultMatch(),
    modes: [],
    maps: [],
    categories: defaultCategories(),
    templates: [],
    rules: [],
    currencies: [],
    items: [],
    lootTables: [],
    buffs: [],
    teams: [],
    visualProfiles: [],
    activeVisualProfileId: null,
    assets: [],
    journey: { visited: [], completed: [] },
  };
}
