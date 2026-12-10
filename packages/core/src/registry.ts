/**
 * Module registry: the extension point of Eden Studio.
 *
 * Everything the editor knows about (entity types and their properties, rule triggers /
 * conditions / actions, zone types, recommendable systems) is declared by modules as data.
 * The built-in "eden.core" module is registered by default; additional modules can add new
 * entity types, properties, rule vocabulary and more without touching unrelated core code.
 *
 * Modules are declarative. They cannot run arbitrary code inside project data; runtime behavior
 * for new vocabulary must be implemented by a runtime adapter (the simulation in `sim/` or the
 * Unity bridge) and advertised through the `runtime` support flags.
 */
import type { PropertyValue } from './schema.js';

export type RuntimeId = 'sim' | 'unity';
export type RuntimeSupport = Partial<Record<RuntimeId, boolean>>;

export type PropertyType = 'number' | 'integer' | 'boolean' | 'text' | 'enum' | 'ref' | 'color' | 'list';
export type RefKind = 'path' | 'lootTable' | 'template' | 'entity' | 'item' | 'currency' | 'buff' | 'team' | 'zone';
export type PropertyGroup =
  | 'identity'
  | 'combat'
  | 'behavior'
  | 'spawning'
  | 'rewards'
  | 'interaction'
  | 'appearance'
  | 'advanced';

export interface PropertyDef {
  key: string;
  label: string;
  type: PropertyType;
  default: PropertyValue;
  group: PropertyGroup;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  options?: { value: string; label: string }[];
  refKind?: RefKind;
  /** Hidden until the developer asks for advanced options (progressive disclosure). */
  advanced?: boolean;
  /** One-line explanation (standard guidance). */
  help: string;
  /** Extra design considerations (detailed guidance). */
  detail?: string;
  /** Radius-like properties are drawn on the map. */
  spatial?: { color: string };
  /** Which runtimes honor this property. Missing = configuration data only. */
  runtime?: RuntimeSupport;
}

export interface EntityTypeDef {
  id: string;
  label: string;
  /** Short glyph used on the blueprint. */
  glyph: string;
  color: string;
  group: 'spawns' | 'combat' | 'structures' | 'interaction' | 'environment' | 'custom';
  description: string;
  teamed: boolean;
  properties: PropertyDef[];
  /** Is this entity type executable by a runtime (as opposed to placement/config only)? */
  runtime: RuntimeSupport;
  /** Default footprint radius in meters for blueprint display. */
  radius: number;
}

export interface RuleParamDef extends Omit<PropertyDef, 'group'> {
  group?: PropertyGroup;
}

export interface TriggerDef {
  id: string;
  /** Plain-language sentence, e.g. "a unit dies". */
  label: string;
  params: RuleParamDef[];
  /** Names of context values available to conditions / actions. */
  provides: string[];
  runtime: RuntimeSupport;
  help: string;
}

export interface ConditionDef {
  id: string;
  label: string;
  params: RuleParamDef[];
  requires: string[];
  runtime: RuntimeSupport;
  help: string;
}

export interface ActionDef {
  id: string;
  label: string;
  params: RuleParamDef[];
  requires: string[];
  runtime: RuntimeSupport;
  help: string;
}

export interface ZoneTypeDef {
  id: string;
  label: string;
  color: string;
  properties: PropertyDef[];
  runtime: RuntimeSupport;
  help: string;
}

export interface SystemDef {
  id: string;
  label: string;
  description: string;
  /** Journey stage where this system is configured. */
  stage: string;
  /** Is there a working implementation (editor + runtime) today? */
  availability: 'available' | 'configuration-only' | 'planned';
}

export interface EdenModuleDef {
  id: string;
  name: string;
  version: string;
  entityTypes?: EntityTypeDef[];
  triggers?: TriggerDef[];
  conditions?: ConditionDef[];
  actions?: ActionDef[];
  zoneTypes?: ZoneTypeDef[];
  systems?: SystemDef[];
}

export class Registry {
  readonly modules: EdenModuleDef[] = [];
  private entityTypeMap = new Map<string, EntityTypeDef>();
  private triggerMap = new Map<string, TriggerDef>();
  private conditionMap = new Map<string, ConditionDef>();
  private actionMap = new Map<string, ActionDef>();
  private zoneTypeMap = new Map<string, ZoneTypeDef>();
  private systemMap = new Map<string, SystemDef>();

  register(module: EdenModuleDef): this {
    if (this.modules.some((m) => m.id === module.id)) {
      throw new Error(`Module "${module.id}" is already registered.`);
    }
    const add = <T extends { id: string }>(map: Map<string, T>, items: T[] | undefined, kind: string) => {
      for (const item of items ?? []) {
        if (map.has(item.id)) throw new Error(`${kind} "${item.id}" from module "${module.id}" is already defined.`);
        map.set(item.id, item);
      }
    };
    add(this.entityTypeMap, module.entityTypes, 'Entity type');
    add(this.triggerMap, module.triggers, 'Trigger');
    add(this.conditionMap, module.conditions, 'Condition');
    add(this.actionMap, module.actions, 'Action');
    add(this.zoneTypeMap, module.zoneTypes, 'Zone type');
    add(this.systemMap, module.systems, 'System');
    this.modules.push(module);
    return this;
  }

  entityType(id: string): EntityTypeDef | undefined {
    return this.entityTypeMap.get(id);
  }
  entityTypes(): EntityTypeDef[] {
    return [...this.entityTypeMap.values()];
  }
  trigger(id: string): TriggerDef | undefined {
    return this.triggerMap.get(id);
  }
  triggers(): TriggerDef[] {
    return [...this.triggerMap.values()];
  }
  condition(id: string): ConditionDef | undefined {
    return this.conditionMap.get(id);
  }
  conditions(): ConditionDef[] {
    return [...this.conditionMap.values()];
  }
  action(id: string): ActionDef | undefined {
    return this.actionMap.get(id);
  }
  actions(): ActionDef[] {
    return [...this.actionMap.values()];
  }
  zoneType(id: string): ZoneTypeDef | undefined {
    return this.zoneTypeMap.get(id);
  }
  zoneTypes(): ZoneTypeDef[] {
    return [...this.zoneTypeMap.values()];
  }
  system(id: string): SystemDef | undefined {
    return this.systemMap.get(id);
  }
  systems(): SystemDef[] {
    return [...this.systemMap.values()];
  }
}

// ---------------------------------------------------------------------------------------------
// Built-in vocabulary
// ---------------------------------------------------------------------------------------------

const BOTH: RuntimeSupport = { sim: true, unity: true };
const NONE: RuntimeSupport = { sim: false, unity: false };

const TEAM_PROP: PropertyDef = {
  key: 'team',
  label: 'Team',
  type: 'ref',
  refKind: 'team',
  default: null,
  group: 'identity',
  help: 'Which side this belongs to. Units attack members of other teams.',
  runtime: BOTH,
};

function combatProps(defaults: {
  hp: number;
  damage: number;
  armor?: number;
  speed?: number;
  attackSpeed?: number;
  attackRange?: number;
}): PropertyDef[] {
  return [
    {
      key: 'maxHp',
      label: 'Maximum HP',
      type: 'number',
      default: defaults.hp,
      min: 1,
      group: 'combat',
      help: 'How much damage it can take before it dies.',
      detail: 'Compare HP against the damage per second of the units that fight it to estimate time-to-kill.',
      runtime: BOTH,
    },
    {
      key: 'damage',
      label: 'Damage per hit',
      type: 'number',
      default: defaults.damage,
      min: 0,
      group: 'combat',
      help: 'Damage dealt by each attack before armor.',
      runtime: BOTH,
    },
    {
      key: 'armor',
      label: 'Armor',
      type: 'number',
      default: defaults.armor ?? 0,
      min: 0,
      group: 'combat',
      advanced: true,
      help: 'Reduces incoming damage. Damage taken = damage x 100 / (100 + armor).',
      runtime: BOTH,
    },
    {
      key: 'attackSpeed',
      label: 'Attacks per second',
      type: 'number',
      default: defaults.attackSpeed ?? 1,
      min: 0.05,
      step: 0.05,
      group: 'combat',
      advanced: true,
      help: 'How many attacks it performs each second.',
      runtime: BOTH,
    },
    {
      key: 'attackRange',
      label: 'Attack range',
      type: 'number',
      unit: 'm',
      default: defaults.attackRange ?? 1.8,
      min: 0.5,
      group: 'combat',
      help: 'How close it must be to hit a target.',
      spatial: { color: '#e05252' },
      runtime: BOTH,
    },
    ...(defaults.speed !== undefined
      ? [
          {
            key: 'moveSpeed',
            label: 'Movement speed',
            type: 'number',
            unit: 'm/s',
            default: defaults.speed,
            min: 0,
            group: 'combat',
            help: 'Walking speed in meters per second.',
            runtime: BOTH,
          } as PropertyDef,
        ]
      : []),
  ];
}

const rewardProps = (xp: number, gold: number): PropertyDef[] => [
  {
    key: 'xpReward',
    label: 'Experience reward',
    type: 'number',
    default: xp,
    min: 0,
    group: 'rewards',
    help: 'Experience given to the killer.',
    runtime: BOTH,
  },
  {
    key: 'goldReward',
    label: 'Gold reward',
    type: 'number',
    default: gold,
    min: 0,
    group: 'rewards',
    help: 'Gold given to the killer.',
    runtime: BOTH,
  },
  {
    key: 'lootTableId',
    label: 'Loot table',
    type: 'ref',
    refKind: 'lootTable',
    default: null,
    group: 'rewards',
    help: 'Items that may drop when it dies.',
    runtime: BOTH,
  },
];

/** Gold dropped on the ground instead of paid directly (team games). Off by default. */
const dropProps = (defaultOwner: 'killer-team' | 'opposite-team'): PropertyDef[] => [
  {
    key: 'rewardDelivery',
    label: 'Gold reward is',
    type: 'enum',
    default: 'direct',
    options: [
      { value: 'direct', label: 'Paid directly to the killer' },
      { value: 'drop', label: 'Dropped on the ground for a hero to pick up' },
    ],
    group: 'rewards',
    help: 'Dropped gold lies where the unit died. Heroes pick it up by walking over it.',
    runtime: BOTH,
  },
  {
    key: 'dropOwner',
    label: 'Dropped gold belongs to',
    type: 'enum',
    default: defaultOwner,
    options: [
      { value: 'killer-team', label: 'The team that dealt the final blow' },
      { value: 'opposite-team', label: "The team opposing this unit's team" },
    ],
    group: 'rewards',
    help: 'Only this team can pick the gold up until the lock time is over. Shown in ally (blue) or enemy (red) text; white once anyone may take it.',
    runtime: BOTH,
  },
  {
    key: 'dropLockTime',
    label: 'Owner-only time',
    type: 'number',
    unit: 's',
    default: 20,
    min: 0,
    group: 'rewards',
    help: 'Seconds only the owning team can pick it up. After that anyone can.',
    runtime: BOTH,
  },
  {
    key: 'dropLifetime',
    label: 'Disappears after',
    type: 'number',
    unit: 's',
    default: 60,
    min: 0,
    group: 'rewards',
    help: 'Seconds before gold nobody picked up disappears. 0 means it stays.',
    advanced: true,
    runtime: BOTH,
  },
  {
    key: 'dropPickupRange',
    label: 'Pick-up range',
    type: 'number',
    unit: 'm',
    default: 2,
    min: 0.2,
    group: 'rewards',
    help: 'How close a hero must walk to pick the gold up.',
    advanced: true,
    runtime: BOTH,
  },
  {
    key: 'dropShareFraction',
    label: 'Share with a nearby ally',
    type: 'number',
    unit: '%',
    default: 0,
    min: 0,
    max: 100,
    group: 'rewards',
    help: 'On pick-up, the nearest ally hero also receives this percentage of the value (on top).',
    advanced: true,
    runtime: BOTH,
  },
  {
    key: 'dropShareRange',
    label: 'Nearby ally range',
    type: 'number',
    unit: 'm',
    default: 10,
    min: 0,
    group: 'rewards',
    help: 'How close the ally must be to share.',
    advanced: true,
    runtime: BOTH,
  },
  {
    key: 'assistGold',
    label: 'Gold for each helper',
    type: 'number',
    default: 0,
    min: 0,
    group: 'rewards',
    help: 'When the gold is picked up, every hero of that team who damaged this unit during the fight also gets this much, wherever they are (alive or not).',
    runtime: BOTH,
  },
];

/** A boss or monster that holds its ground and controls an area around it. Off by default. */
const arenaProps = (): PropertyDef[] => [
  {
    key: 'stationary',
    label: 'Never moves',
    type: 'boolean',
    default: false,
    group: 'behavior',
    help: 'On: it stays on its spot and fights from there.',
    runtime: BOTH,
  },
  {
    key: 'arenaRadius',
    label: 'Arena radius',
    type: 'number',
    unit: 'm',
    default: 0,
    min: 0,
    group: 'behavior',
    help: 'Its fighting area. 0 = no arena. While fighting it hurts and slows every enemy hero inside; when no hero is left inside it stops fighting.',
    spatial: { color: '#862e9c' },
    runtime: BOTH,
  },
  {
    key: 'arenaDamagePerSecond',
    label: 'Arena damage per second',
    type: 'number',
    default: 0,
    min: 0,
    group: 'behavior',
    help: 'Damage per second to every hero inside the arena while it fights.',
    runtime: BOTH,
  },
  {
    key: 'arenaSlowPercent',
    label: 'Arena slow',
    type: 'number',
    unit: '%',
    default: 0,
    min: 0,
    max: 95,
    group: 'behavior',
    help: 'Heroes inside the arena move this much slower while it fights.',
    runtime: BOTH,
  },
  {
    key: 'regenPercentPerSecond',
    label: 'Healing out of combat',
    type: 'number',
    unit: '% HP/s',
    default: 0,
    min: 0,
    group: 'behavior',
    help: 'After it stops fighting it heals gradually by this share of its maximum HP each second, until full. 0 = heal instantly (as before).',
    runtime: BOTH,
  },
];

const monsterBehaviorProps = (aggro: number, leash: number, respawn: number): PropertyDef[] => [
  {
    key: 'aggression',
    label: 'Aggression',
    type: 'enum',
    default: 'aggressive',
    options: [
      { value: 'aggressive', label: 'Aggressive: attacks anyone who comes close' },
      { value: 'defensive', label: 'Defensive: only fights back when attacked' },
      { value: 'passive', label: 'Passive: never attacks' },
    ],
    group: 'behavior',
    help: 'When the monster starts a fight.',
    runtime: BOTH,
  },
  {
    key: 'aggroRange',
    label: 'Aggro range',
    type: 'number',
    unit: 'm',
    default: aggro,
    min: 0,
    group: 'behavior',
    help: 'How close an enemy must come before an aggressive monster attacks.',
    spatial: { color: '#f0a030' },
    runtime: BOTH,
  },
  {
    key: 'leashRange',
    label: 'Leash range',
    type: 'number',
    unit: 'm',
    default: leash,
    min: 0,
    group: 'behavior',
    help: 'How far from its home it will chase before giving up and returning.',
    detail:
      'Leashing stops players from dragging monsters across the map. A leash a little larger than the camp keeps fights local.',
    spatial: { color: '#8c6cf0' },
    runtime: BOTH,
  },
  {
    key: 'resetOnLeash',
    label: 'Heal when returning home',
    type: 'boolean',
    default: true,
    group: 'behavior',
    advanced: true,
    help: 'Restore full HP after leashing back to its home.',
    runtime: BOTH,
  },
  {
    key: 'targetPriority',
    label: 'Target priority',
    type: 'enum',
    default: 'closest',
    options: [
      { value: 'closest', label: 'Closest enemy' },
      { value: 'lowest-hp', label: 'Enemy with the lowest HP' },
      { value: 'first-attacker', label: 'Whoever attacked first' },
    ],
    group: 'behavior',
    advanced: true,
    help: 'Which enemy it chooses when several are in range.',
    runtime: BOTH,
  },
  {
    key: 'spawnCount',
    label: 'Spawn quantity',
    type: 'integer',
    default: 1,
    min: 1,
    max: 20,
    group: 'spawning',
    help: 'How many monsters appear at this spot.',
    runtime: BOTH,
  },
  {
    key: 'initialSpawnTime',
    label: 'First spawn time',
    type: 'number',
    unit: 's',
    default: 0,
    min: 0,
    group: 'spawning',
    help: 'Seconds after the match starts before it first appears.',
    runtime: BOTH,
  },
  {
    key: 'respawnTime',
    label: 'Respawn time',
    type: 'number',
    unit: 's',
    default: respawn,
    min: 0,
    group: 'spawning',
    help: 'Seconds after death before it returns. 0 means it never respawns.',
    runtime: BOTH,
  },
];

const interactionRange = (d: number): PropertyDef => ({
  key: 'interactionRange',
  label: 'Interaction range',
  type: 'number',
  unit: 'm',
  default: d,
  min: 0.5,
  group: 'interaction',
  help: 'How close a player must be to interact.',
  spatial: { color: '#3aa0e0' },
  runtime: BOTH,
});

export const CORE_ENTITY_TYPES: EntityTypeDef[] = [
  {
    id: 'player-spawn',
    label: 'Player spawn',
    glyph: 'P',
    color: '#2f9e44',
    group: 'spawns',
    description: 'Where players appear at the start and after dying.',
    teamed: true,
    radius: 1.5,
    runtime: BOTH,
    properties: [TEAM_PROP],
  },
  {
    id: 'monster',
    label: 'Monster',
    glyph: 'M',
    color: '#c2410c',
    group: 'combat',
    description: 'A neutral creature that guards its spot, chases enemies and respawns.',
    teamed: false,
    radius: 1,
    runtime: BOTH,
    properties: [
      ...combatProps({ hp: 400, damage: 25, speed: 3.5, attackRange: 2 }),
      ...monsterBehaviorProps(6, 14, 60),
      ...arenaProps(),
      ...rewardProps(60, 40),
      ...dropProps('killer-team'),
    ],
  },
  {
    id: 'boss',
    label: 'Boss',
    glyph: 'B',
    color: '#7c2d12',
    group: 'combat',
    description: 'A powerful monster, usually an objective. Behaves like a monster with larger values.',
    teamed: false,
    radius: 2.5,
    runtime: BOTH,
    properties: [
      ...combatProps({ hp: 4000, damage: 120, armor: 40, speed: 3, attackRange: 3.5 }),
      ...monsterBehaviorProps(8, 16, 300),
      ...arenaProps(),
      ...rewardProps(600, 300),
      ...dropProps('killer-team'),
    ],
  },
  {
    id: 'minion-spawner',
    label: 'Minion spawn',
    glyph: 'W',
    color: '#1971c2',
    group: 'spawns',
    description: 'Sends waves of minions along a path (a lane).',
    teamed: true,
    radius: 1.5,
    runtime: BOTH,
    properties: [
      TEAM_PROP,
      {
        key: 'pathId',
        label: 'Path',
        type: 'ref',
        refKind: 'path',
        default: null,
        group: 'behavior',
        help: 'The path (lane) minions follow.',
        runtime: BOTH,
      },
      {
        key: 'minionsPerWave',
        label: 'Minions per wave',
        type: 'integer',
        default: 3,
        min: 1,
        max: 12,
        group: 'spawning',
        help: 'How many minions spawn in each wave.',
        runtime: BOTH,
      },
      {
        key: 'firstWaveTime',
        label: 'First wave time',
        type: 'number',
        unit: 's',
        default: 5,
        min: 0,
        group: 'spawning',
        help: 'Seconds after the match starts before the first wave.',
        runtime: BOTH,
      },
      {
        key: 'waveInterval',
        label: 'Time between waves',
        type: 'number',
        unit: 's',
        default: 30,
        min: 1,
        group: 'spawning',
        help: 'Seconds between waves.',
        runtime: BOTH,
      },
      {
        key: 'minionHp',
        label: 'Minion HP',
        type: 'number',
        default: 300,
        min: 1,
        group: 'combat',
        help: 'HP of each minion.',
        runtime: BOTH,
      },
      {
        key: 'minionDamage',
        label: 'Minion damage',
        type: 'number',
        default: 12,
        min: 0,
        group: 'combat',
        help: 'Damage of each minion attack.',
        runtime: BOTH,
      },
      {
        key: 'minionSpeed',
        label: 'Minion speed',
        type: 'number',
        unit: 'm/s',
        default: 3.2,
        min: 0.1,
        group: 'combat',
        help: 'Minion walking speed.',
        runtime: BOTH,
      },
      {
        key: 'minionAttackRange',
        label: 'Minion attack range',
        type: 'number',
        unit: 'm',
        default: 1.8,
        min: 0.5,
        group: 'combat',
        advanced: true,
        help: 'How close a minion must be to hit.',
        runtime: BOTH,
      },
      {
        key: 'minionAggroRange',
        label: 'Minion sight range',
        type: 'number',
        unit: 'm',
        default: 6,
        min: 0,
        group: 'behavior',
        advanced: true,
        help: 'Minions leave their path to fight enemies within this distance.',
        runtime: BOTH,
      },
      ...rewardProps(20, 15).slice(0, 2),
      ...dropProps('opposite-team'),
    ],
  },
  {
    id: 'turret',
    label: 'Turret',
    glyph: 'T',
    color: '#5c7cfa',
    group: 'structures',
    description: 'A defensive tower that shoots enemies in range.',
    teamed: true,
    radius: 1.5,
    runtime: BOTH,
    properties: [
      TEAM_PROP,
      ...combatProps({ hp: 2500, damage: 90, armor: 30, attackSpeed: 0.8, attackRange: 8 }),
      {
        key: 'targetPriority',
        label: 'Target priority',
        type: 'enum',
        default: 'minions-first',
        options: [
          { value: 'minions-first', label: 'Minions before players' },
          { value: 'closest', label: 'Closest enemy' },
        ],
        group: 'behavior',
        help: 'Which enemy the turret shoots first.',
        runtime: BOTH,
      },
      ...rewardProps(150, 250).slice(0, 2),
    ],
  },
  {
    id: 'structure',
    label: 'Structure',
    glyph: 'S',
    color: '#495057',
    group: 'structures',
    description: 'A building, such as a base core. Can be destructible.',
    teamed: true,
    radius: 3,
    runtime: BOTH,
    properties: [
      TEAM_PROP,
      {
        key: 'destructible',
        label: 'Can be destroyed',
        type: 'boolean',
        default: true,
        group: 'combat',
        help: 'Whether enemies can damage and destroy it.',
        runtime: BOTH,
      },
      ...combatProps({ hp: 5000, damage: 0, armor: 50 }).filter((p) => ['maxHp', 'armor'].includes(p.key)),
      {
        key: 'footprint',
        label: 'Footprint radius',
        type: 'number',
        unit: 'm',
        default: 3,
        min: 0.5,
        group: 'appearance',
        help: 'Size of the building. Units walk around it.',
        runtime: BOTH,
      },
      ...rewardProps(300, 500).slice(0, 2),
    ],
  },
  {
    id: 'vendor',
    label: 'Vendor',
    glyph: '$',
    color: '#e8a400',
    group: 'interaction',
    description: 'A shop where players buy items.',
    teamed: true,
    radius: 1,
    runtime: { sim: true, unity: true },
    properties: [
      TEAM_PROP,
      interactionRange(4),
      {
        key: 'inventory',
        label: 'Items for sale',
        type: 'list',
        refKind: 'item',
        default: [],
        group: 'interaction',
        help: 'Which items this vendor sells.',
        runtime: { sim: true, unity: true },
      },
      {
        key: 'priceMultiplier',
        label: 'Price multiplier',
        type: 'number',
        default: 1,
        min: 0,
        step: 0.05,
        group: 'interaction',
        advanced: true,
        help: 'Multiply all item prices, e.g. 1.2 = 20% more expensive.',
        runtime: { sim: true, unity: true },
      },
      {
        key: 'purchaseRestriction',
        label: 'Who can buy',
        type: 'enum',
        default: 'anyone',
        options: [
          { value: 'anyone', label: 'Anyone' },
          { value: 'same-team', label: 'Only players of the vendor team' },
        ],
        group: 'interaction',
        help: 'Restrict purchases to a team.',
        runtime: { sim: true, unity: true },
      },
    ],
  },
  {
    id: 'npc',
    label: 'NPC',
    glyph: 'N',
    color: '#0c8599',
    group: 'interaction',
    description: 'A non-player character players can talk to.',
    teamed: false,
    radius: 0.8,
    runtime: { sim: true, unity: true },
    properties: [
      interactionRange(3),
      {
        key: 'dialogue',
        label: 'What it says',
        type: 'text',
        default: 'Hello, traveller.',
        group: 'interaction',
        help: 'Text shown when a player interacts.',
        runtime: { sim: true, unity: true },
      },
    ],
  },
  {
    id: 'objective',
    label: 'Objective',
    glyph: 'O',
    color: '#d6336c',
    group: 'structures',
    description: 'A goal marker, such as a capture point.',
    teamed: true,
    radius: 2,
    runtime: { sim: true, unity: true },
    properties: [
      TEAM_PROP,
      {
        key: 'objectiveType',
        label: 'Objective type',
        type: 'enum',
        default: 'capture',
        options: [
          { value: 'capture', label: 'Capture point' },
          { value: 'destroy', label: 'Destroy' },
          { value: 'collect', label: 'Collect' },
        ],
        group: 'identity',
        help: 'What players do with this objective. Behavior beyond a marker is planned.',
      },
      interactionRange(3),
    ],
  },
  {
    id: 'capture-point',
    label: 'Capture point',
    glyph: 'L',
    color: '#e8b400',
    group: 'structures',
    description:
      'A spot a team claims by hitting it, such as a lantern. Every basic attack counts as one hit, whatever its damage. When its hits run out it belongs to the attacker\'s team, refills, and (with fog of war on) shows that team the area around it.',
    teamed: true,
    radius: 0.8,
    runtime: BOTH,
    properties: [
      { ...TEAM_PROP, help: 'The side that owns it at the start (empty: neutral, no one gets its vision).', runtime: BOTH },
      {
        key: 'hitsToClaim',
        label: 'Hits to claim',
        type: 'integer',
        default: 3,
        min: 1,
        group: 'combat',
        help: 'How many hits claim it. Every attack counts as one hit.',
        runtime: BOTH,
      },
      {
        key: 'spellsCount',
        label: 'Spells count as hits',
        type: 'boolean',
        default: false,
        group: 'combat',
        help: 'Off: only basic attacks claim it; spells are ignored. Spells are planned, so today only basic attacks exist.',
        runtime: NONE,
      },
      {
        key: 'reclaimable',
        label: 'Can be claimed back',
        type: 'boolean',
        default: true,
        group: 'behavior',
        help: 'On: the other team can claim it back, any number of times.',
        runtime: BOTH,
      },
      {
        key: 'visionRadius',
        label: 'Vision radius',
        type: 'number',
        unit: 'm',
        default: 10,
        min: 0,
        group: 'behavior',
        help: 'The owning team sees the area this far around it (when fog of war is on in the match settings).',
        spatial: { color: '#e8b400' },
        runtime: BOTH,
      },
    ],
  },
  {
    id: 'treasure-chest',
    label: 'Treasure chest',
    glyph: 'C',
    color: '#b08900',
    group: 'interaction',
    description: 'Gives loot when opened.',
    teamed: false,
    radius: 0.8,
    runtime: BOTH,
    properties: [
      interactionRange(2.5),
      {
        key: 'lootTableId',
        label: 'Loot table',
        type: 'ref',
        refKind: 'lootTable',
        default: null,
        group: 'rewards',
        help: 'What the chest gives.',
        runtime: BOTH,
      },
      {
        key: 'goldReward',
        label: 'Gold inside',
        type: 'number',
        default: 50,
        min: 0,
        group: 'rewards',
        help: 'Gold given when opened.',
        runtime: BOTH,
      },
      {
        key: 'respawnTime',
        label: 'Refill time',
        type: 'number',
        unit: 's',
        default: 120,
        min: 0,
        group: 'spawning',
        help: 'Seconds before it can be opened again. 0 = only once.',
        runtime: BOTH,
      },
    ],
  },
  {
    id: 'portal',
    label: 'Portal',
    glyph: '@',
    color: '#9c36b5',
    group: 'interaction',
    description: 'Teleports players to another portal or entity.',
    teamed: false,
    radius: 1.2,
    runtime: BOTH,
    properties: [
      interactionRange(2),
      {
        key: 'targetEntityId',
        label: 'Destination',
        type: 'ref',
        refKind: 'entity',
        default: null,
        group: 'interaction',
        help: 'Where the portal sends players.',
        runtime: BOTH,
      },
    ],
  },
  {
    id: 'interaction-point',
    label: 'Interaction point',
    glyph: '!',
    color: '#1098ad',
    group: 'interaction',
    description: 'A spot players can interact with. Combine with rules for custom behavior.',
    teamed: false,
    radius: 0.8,
    runtime: BOTH,
    properties: [
      interactionRange(2),
      {
        key: 'message',
        label: 'Message',
        type: 'text',
        default: '',
        group: 'interaction',
        help: 'Optional text shown when used.',
        runtime: BOTH,
      },
    ],
  },
  {
    id: 'environment-object',
    label: 'Environment object',
    glyph: '*',
    color: '#5c940d',
    group: 'environment',
    description: 'Trees, rocks, crates and other props.',
    teamed: false,
    radius: 1,
    runtime: BOTH,
    properties: [
      {
        key: 'visual',
        label: 'Kind',
        type: 'enum',
        default: 'tree',
        options: [
          { value: 'tree', label: 'Tree' },
          { value: 'rock', label: 'Rock' },
          { value: 'bush', label: 'Bush' },
          { value: 'crate', label: 'Crate' },
        ],
        group: 'appearance',
        help: 'Placeholder appearance until you choose an asset.',
        runtime: BOTH,
      },
      {
        key: 'blocking',
        label: 'Blocks movement',
        type: 'boolean',
        default: true,
        group: 'behavior',
        help: 'Whether units must walk around it.',
        runtime: BOTH,
      },
      {
        key: 'footprint',
        label: 'Footprint radius',
        type: 'number',
        unit: 'm',
        default: 1,
        min: 0.1,
        group: 'appearance',
        help: 'Size on the ground.',
        runtime: BOTH,
      },
    ],
  },
  {
    id: 'custom',
    label: 'Custom entity',
    glyph: '?',
    color: '#868e96',
    group: 'custom',
    description: 'A placeholder for something Eden Studio does not model yet. Add your own properties.',
    teamed: true,
    radius: 1,
    runtime: NONE,
    properties: [TEAM_PROP],
  },
];

const SUBJECT_TYPE_PARAM: RuleParamDef = {
  key: 'subjectType',
  label: 'What',
  type: 'enum',
  default: 'any',
  options: [
    { value: 'any', label: 'any unit' },
    { value: 'monster', label: 'a monster' },
    { value: 'boss', label: 'a boss' },
    { value: 'minion', label: 'a minion' },
    { value: 'turret', label: 'a turret' },
    { value: 'structure', label: 'a structure' },
    { value: 'player', label: 'a player' },
  ],
  help: 'Which kind of unit the rule reacts to.',
};

const RECIPIENT_PARAM: RuleParamDef = {
  key: 'recipient',
  label: 'Who receives it',
  type: 'enum',
  default: 'killer',
  options: [
    { value: 'killer', label: 'the killer' },
    { value: 'subject', label: 'the unit itself' },
    { value: 'killer-team', label: "everyone on the killer's team" },
    { value: 'all-players', label: 'all players' },
  ],
  help: 'Who the action applies to.',
};

export const CORE_TRIGGERS: TriggerDef[] = [
  {
    id: 'entity.died',
    label: 'a unit dies',
    params: [SUBJECT_TYPE_PARAM],
    provides: ['subject', 'killer'],
    runtime: BOTH,
    help: 'Runs when a monster, minion, structure, turret or player dies.',
  },
  {
    id: 'entity.spawned',
    label: 'a unit spawns',
    params: [SUBJECT_TYPE_PARAM],
    provides: ['subject'],
    runtime: BOTH,
    help: 'Runs each time a unit appears.',
  },
  {
    id: 'zone.entered',
    label: 'a unit enters a zone',
    params: [
      { key: 'zoneId', label: 'Zone', type: 'ref', refKind: 'zone', default: null, help: 'Leave empty to use the zone the rule belongs to.' },
      SUBJECT_TYPE_PARAM,
    ],
    provides: ['subject', 'zone'],
    runtime: BOTH,
    help: 'Runs when a unit walks into a zone.',
  },
  {
    id: 'zone.exited',
    label: 'a unit leaves a zone',
    params: [
      { key: 'zoneId', label: 'Zone', type: 'ref', refKind: 'zone', default: null, help: 'Leave empty to use the zone the rule belongs to.' },
      SUBJECT_TYPE_PARAM,
    ],
    provides: ['subject', 'zone'],
    runtime: BOTH,
    help: 'Runs when a unit walks out of a zone.',
  },
  {
    id: 'match.time',
    label: 'the match clock reaches a time',
    params: [
      { key: 'seconds', label: 'Time', type: 'number', unit: 's', default: 60, min: 0, help: 'Seconds since the match started.' },
      { key: 'repeatEvery', label: 'Repeat every', type: 'number', unit: 's', default: 0, min: 0, help: '0 = only once.' },
    ],
    provides: [],
    runtime: BOTH,
    help: 'Runs at a point in time, optionally repeating.',
  },
  {
    id: 'entity.interacted',
    label: 'a player interacts with something',
    params: [
      {
        key: 'subjectType',
        label: 'With what',
        type: 'enum',
        default: 'any',
        options: [
          { value: 'any', label: 'anything' },
          { value: 'vendor', label: 'a vendor' },
          { value: 'npc', label: 'an NPC' },
          { value: 'treasure-chest', label: 'a treasure chest' },
          { value: 'portal', label: 'a portal' },
          { value: 'interaction-point', label: 'an interaction point' },
        ],
        help: 'What the player used.',
      },
    ],
    provides: ['subject', 'player'],
    runtime: BOTH,
    help: 'Runs when a player uses a vendor, chest, NPC, portal or interaction point.',
  },
  {
    id: 'boss.phase',
    label: 'a boss changes phase',
    params: [{ key: 'hpPercent', label: 'At HP', type: 'number', unit: '%', default: 50, min: 1, max: 99, help: 'Phase threshold.' }],
    provides: ['subject'],
    runtime: NONE,
    help: 'Planned: boss phases are not executable yet.',
  },
  {
    id: 'item.consumed',
    label: 'an item is consumed',
    params: [{ key: 'itemId', label: 'Item', type: 'ref', refKind: 'item', default: null, help: 'Which item.' }],
    provides: ['player'],
    runtime: NONE,
    help: 'Planned: consumable items are not executable yet.',
  },
];

export const CORE_CONDITIONS: ConditionDef[] = [
  {
    id: 'killer.isPlayer',
    label: 'the killer is a player',
    params: [],
    requires: ['killer'],
    runtime: BOTH,
    help: 'True when a player landed the final hit.',
  },
  {
    id: 'subject.team',
    label: 'the unit belongs to a team',
    params: [{ key: 'team', label: 'Team', type: 'ref', refKind: 'team', default: null, help: 'Which team.' }],
    requires: ['subject'],
    runtime: BOTH,
    help: "Checks the unit's team.",
  },
  {
    id: 'killer.team',
    label: 'the killer belongs to a team',
    params: [{ key: 'team', label: 'Team', type: 'ref', refKind: 'team', default: null, help: 'Which team.' }],
    requires: ['killer'],
    runtime: BOTH,
    help: "Checks the killer's team.",
  },
  {
    id: 'subject.template',
    label: 'the unit uses a template',
    params: [{ key: 'templateId', label: 'Template', type: 'ref', refKind: 'template', default: null, help: 'Which template.' }],
    requires: ['subject'],
    runtime: BOTH,
    help: 'Checks which template the unit was made from.',
  },
  {
    id: 'random.chance',
    label: 'a random chance succeeds',
    params: [{ key: 'percent', label: 'Chance', type: 'number', unit: '%', default: 50, min: 0, max: 100, help: 'Probability.' }],
    requires: [],
    runtime: BOTH,
    help: 'Succeeds with the given probability.',
  },
  {
    id: 'player.hasCurrency',
    label: 'the player has enough currency',
    params: [
      { key: 'currencyId', label: 'Currency', type: 'ref', refKind: 'currency', default: null, help: 'Which currency.' },
      { key: 'amount', label: 'At least', type: 'number', default: 100, min: 0, help: 'Required amount.' },
    ],
    requires: ['player'],
    runtime: BOTH,
    help: 'Checks a player balance.',
  },
  {
    id: 'match.timeAtLeast',
    label: 'the match has lasted at least',
    params: [{ key: 'seconds', label: 'Seconds', type: 'number', unit: 's', default: 300, min: 0, help: 'Match time.' }],
    requires: [],
    runtime: BOTH,
    help: 'Checks the match clock.',
  },
];

const TARGET_PARAM: RuleParamDef = {
  key: 'target',
  label: 'Target',
  type: 'enum',
  default: 'subject',
  options: [
    { value: 'subject', label: 'the unit' },
    { value: 'killer', label: 'the killer' },
    { value: 'player', label: 'the player' },
  ],
  help: 'Who the action affects.',
};

export const CORE_ACTIONS: ActionDef[] = [
  {
    id: 'currency.award',
    label: 'award currency',
    params: [
      { key: 'currencyId', label: 'Currency', type: 'ref', refKind: 'currency', default: 'gold', help: 'Which currency.' },
      { key: 'amount', label: 'Amount', type: 'number', default: 50, help: 'How much.' },
      RECIPIENT_PARAM,
    ],
    requires: [],
    runtime: BOTH,
    help: 'Gives currency.',
  },
  {
    id: 'xp.grant',
    label: 'grant experience',
    params: [{ key: 'amount', label: 'Amount', type: 'number', default: 50, help: 'How much experience.' }, RECIPIENT_PARAM],
    requires: [],
    runtime: BOTH,
    help: 'Gives experience points.',
  },
  {
    id: 'loot.roll',
    label: 'roll a loot table',
    params: [{ key: 'lootTableId', label: 'Loot table', type: 'ref', refKind: 'lootTable', default: null, help: 'Which loot table.' }, RECIPIENT_PARAM],
    requires: [],
    runtime: BOTH,
    help: 'Rolls each entry of a loot table and gives what drops.',
  },
  {
    id: 'buff.apply',
    label: 'apply a buff or debuff',
    params: [
      { key: 'buffId', label: 'Buff', type: 'ref', refKind: 'buff', default: null, help: 'Which buff.' },
      {
        ...TARGET_PARAM,
        options: [...TARGET_PARAM.options!, { value: 'killer-team', label: "every hero on the killer's team" }],
      },
    ],
    requires: [],
    runtime: BOTH,
    help: 'Applies a temporary stat change.',
  },
  {
    id: 'unit.heal',
    label: 'heal',
    params: [{ key: 'amount', label: 'Amount', type: 'number', default: 100, min: 0, help: 'HP restored.' }, TARGET_PARAM],
    requires: [],
    runtime: BOTH,
    help: 'Restores HP.',
  },
  {
    id: 'unit.damage',
    label: 'deal damage',
    params: [{ key: 'amount', label: 'Amount', type: 'number', default: 100, min: 0, help: 'Damage dealt.' }, TARGET_PARAM],
    requires: [],
    runtime: BOTH,
    help: 'Deals damage (ignores armor).',
  },
  {
    id: 'respawn.schedule',
    label: 'schedule respawn',
    params: [{ key: 'delay', label: 'After', type: 'number', unit: 's', default: 30, min: 0, help: 'Seconds until it returns.' }],
    requires: ['subject'],
    runtime: BOTH,
    help: 'Overrides when the unit that died comes back.',
  },
  {
    id: 'message.show',
    label: 'show a message',
    params: [{ key: 'text', label: 'Text', type: 'text', default: 'Something happened!', help: 'Message shown on screen.' }],
    requires: [],
    runtime: BOTH,
    help: 'Shows text to players.',
  },
  {
    id: 'entity.spawn',
    label: 'spawn units from a template',
    params: [
      { key: 'templateId', label: 'Template', type: 'ref', refKind: 'template', default: null, help: 'Monster or boss template to spawn.' },
      { key: 'count', label: 'How many', type: 'integer', default: 1, min: 1, max: 20, help: 'Number of units.' },
      {
        key: 'at',
        label: 'Where',
        type: 'enum',
        default: 'subject',
        options: [
          { value: 'subject', label: 'where the unit is' },
          { value: 'zone-center', label: 'in the middle of the zone' },
        ],
        help: 'Spawn location.',
      },
    ],
    requires: [],
    runtime: BOTH,
    help: 'Spawns monsters or bosses from a template.',
  },
  {
    id: 'match.end',
    label: 'end the match',
    params: [
      {
        key: 'winner',
        label: 'Winner',
        type: 'enum',
        default: 'killer-team',
        options: [
          { value: 'killer-team', label: "the killer's team" },
          { value: 'other-team', label: "the other team (not the unit's)" },
        ],
        help: 'Which team wins.',
      },
    ],
    requires: [],
    runtime: BOTH,
    help: 'Ends the match and announces the winner.',
  },
  {
    id: 'unit.teleport',
    label: 'teleport to an entity',
    params: [{ key: 'entityId', label: 'Destination', type: 'ref', refKind: 'entity', default: null, help: 'Where to.' }, TARGET_PARAM],
    requires: [],
    runtime: NONE,
    help: 'Planned: rule-driven teleport is not executable yet (portals work).',
  },
];

export const CORE_ZONE_TYPES: ZoneTypeDef[] = [
  {
    id: 'safe',
    label: 'Safe zone',
    color: '#51cf66',
    runtime: BOTH,
    help: 'Players inside cannot be damaged.',
    properties: [
      {
        key: 'protectedTeam',
        label: 'Protects',
        type: 'ref',
        refKind: 'team',
        default: null,
        group: 'behavior',
        help: 'Leave empty to protect every player; pick a team to protect only that team.',
        runtime: BOTH,
      },
    ],
  },
  {
    id: 'healing',
    label: 'Healing zone',
    color: '#94d82d',
    runtime: BOTH,
    help: 'Restores HP over time to units inside.',
    properties: [
      {
        key: 'healPerSecond',
        label: 'Healing per second',
        type: 'number',
        default: 40,
        min: 0,
        group: 'behavior',
        help: 'HP restored each second.',
        runtime: BOTH,
      },
      {
        key: 'team',
        label: 'Heals team',
        type: 'ref',
        refKind: 'team',
        default: null,
        group: 'behavior',
        help: 'Leave empty to heal everyone.',
        runtime: BOTH,
      },
    ],
  },
  {
    id: 'restricted',
    label: 'Restricted area',
    color: '#fa5252',
    runtime: BOTH,
    help: 'Only one team may enter; others are pushed out.',
    properties: [
      {
        key: 'allowedTeam',
        label: 'Allowed team',
        type: 'ref',
        refKind: 'team',
        default: null,
        group: 'behavior',
        help: 'The team allowed inside.',
        runtime: BOTH,
      },
    ],
  },
  { id: 'pvp', label: 'PvP zone', color: '#e64980', runtime: BOTH, help: 'Players may fight each other here. Use rules for entry and exit behavior.', properties: [] },
  { id: 'boss-arena', label: 'Boss arena', color: '#862e9c', runtime: BOTH, help: 'An arena around a boss. Use rules for entry and exit behavior.', properties: [] },
  {
    id: 'grove',
    label: 'Grove / brush',
    color: '#2b8a3e',
    runtime: BOTH,
    help: 'Dense trees or tall grass that units walk through. With fog of war on, it blocks line of sight.',
    properties: [
      {
        key: 'blocksSight',
        label: 'Blocks line of sight',
        type: 'boolean',
        default: true,
        group: 'behavior',
        help: 'On: nobody sees through or into it from outside (fog of war must be on in the match settings).',
        runtime: BOTH,
      },
    ],
  },
  { id: 'fog', label: 'Fog-of-war region', color: '#495057', runtime: NONE, help: 'Planned: vision rules are not executable yet.', properties: [] },
  { id: 'seasonal', label: 'Seasonal region', color: '#fd7e14', runtime: NONE, help: 'Planned: seasonal changes are not executable yet.', properties: [] },
  { id: 'custom', label: 'Custom zone', color: '#adb5bd', runtime: BOTH, help: 'A zone with no built-in behavior; attach rules to it.', properties: [] },
];

export const CORE_SYSTEMS: SystemDef[] = [
  { id: 'map-designer', label: 'Map Designer', description: 'Draw or import the playable map.', stage: 'map', availability: 'available' },
  { id: 'teams', label: 'Teams', description: 'Opposing sides (for example blue and red).', stage: 'define', availability: 'available' },
  { id: 'click-to-move', label: 'Click-to-move movement', description: 'Players click where they want to go.', stage: 'player', availability: 'available' },
  { id: 'top-down-camera', label: 'Top-down camera', description: 'A camera looking down on the character.', stage: 'player', availability: 'available' },
  { id: 'basic-combat', label: 'Basic combat', description: 'HP, damage, attack range and attack speed.', stage: 'player', availability: 'available' },
  { id: 'symmetry', label: 'Map symmetry', description: 'Mirror or rotate the map so both sides are fair.', stage: 'map', availability: 'available' },
  { id: 'lanes-minions', label: 'Lanes and minions', description: 'Waves of minions walking along lanes.', stage: 'population', availability: 'available' },
  { id: 'monster-camps', label: 'Monster camps', description: 'Neutral monsters that guard spots and respawn.', stage: 'population', availability: 'available' },
  { id: 'turrets-structures', label: 'Turrets and structures', description: 'Defensive towers and base buildings.', stage: 'population', availability: 'available' },
  { id: 'world-rules', label: 'World rules', description: 'WHEN-IF-THEN rules for rewards, zones and events.', stage: 'rules', availability: 'available' },
  { id: 'progression', label: 'Experience and gold', description: 'Players earn experience and gold.', stage: 'items', availability: 'configuration-only' },
  { id: 'loot', label: 'Loot', description: 'Items dropped from monsters and chests.', stage: 'items', availability: 'configuration-only' },
  { id: 'vendors', label: 'Vendors and items', description: 'Shops that sell items.', stage: 'items', availability: 'configuration-only' },
  { id: 'abilities', label: 'Abilities', description: 'Spells and skills with cooldowns and costs.', stage: 'combat', availability: 'planned' },
  { id: 'persistent-world', label: 'Persistent world', description: 'A world that keeps existing between sessions.', stage: 'define', availability: 'planned' },
  { id: 'online-multiplayer', label: 'Online multiplayer infrastructure', description: 'Servers, accounts and hosting guidance.', stage: 'publish', availability: 'planned' },
  { id: 'game-modes', label: 'Multiple game modes', description: 'Several modes sharing characters and items.', stage: 'define', availability: 'configuration-only' },
  { id: 'art-direction', label: 'Art direction', description: 'Visual style, lighting and shading.', stage: 'art', availability: 'available' },
];

export const CORE_MODULE: EdenModuleDef = {
  id: 'eden.core',
  name: 'Eden Studio core toolkit',
  version: '0.1.0',
  entityTypes: CORE_ENTITY_TYPES,
  triggers: CORE_TRIGGERS,
  conditions: CORE_CONDITIONS,
  actions: CORE_ACTIONS,
  zoneTypes: CORE_ZONE_TYPES,
  systems: CORE_SYSTEMS,
};

export function createRegistry(extraModules: EdenModuleDef[] = []): Registry {
  const r = new Registry();
  r.register(CORE_MODULE);
  for (const m of extraModules) r.register(m);
  return r;
}

/** The default registry shared by the editor and the build pipeline. */
export const defaultRegistry = createRegistry();
