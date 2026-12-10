/**
 * Reference simulation of the playable prototype.
 *
 * Runs a build manifest deterministically (fixed time step, seeded random numbers) so behavior
 * can be tested without Unity: click-to-move with pathfinding, monsters with aggro / leash /
 * respawn, minion waves following lanes, turrets, structures, zones and the supported world
 * rules. Every decision is logged in plain language, which powers rule debugging ("why did this
 * monster stop chasing me?").
 *
 * The Unity runtime in the bridge package implements the same semantics.
 */
import { createRng } from '../ids.js';
import { fromEngine, propValue, type BuildEntity, type BuildManifest, type BuildProp, type BuildRule, type BuildZone } from '../build.js';
import type { PropertyValue, Vec2 } from '../schema.js';
import { defaultRegistry, type Registry } from '../registry.js';
import { NavGrid } from './nav.js';

export type UnitKind = 'player' | 'monster' | 'boss' | 'minion' | 'turret' | 'structure';

export interface Buff {
  buffId: string;
  stat: string;
  amount: number;
  mode: string;
  until: number;
}

export interface SimUnit {
  id: string;
  kind: UnitKind;
  /** The placed entity this unit comes from (spawner for minions). */
  entityId: string;
  templateId: string;
  name: string;
  team: string;
  pos: Vec2;
  home: Vec2;
  radius: number;
  hp: number;
  maxHp: number;
  damage: number;
  armor: number;
  attackRange: number;
  attackSpeed: number;
  moveSpeed: number;
  aggroRange: number;
  leashRange: number;
  aggression: string;
  targetPriority: string;
  resetOnLeash: boolean;
  destructible: boolean;
  xpReward: number;
  goldReward: number;
  lootTableId: string;
  alive: boolean;
  state: 'idle' | 'moving' | 'chasing' | 'returning' | 'lane' | 'dead';
  targetId: string | null;
  path: Vec2[];
  pathAge: number;
  attackCooldown: number;
  lastAttackerId: string | null;
  lanePoints: Vec2[];
  laneIndex: number;
  buffs: Buff[];
  gold: number;
  xp: number;
  inventory: string[];
  currencies: Record<string, number>;
  zones: string[];
  spawnerId: string;
}

export interface SimEvent {
  t: number;
  kind:
    | 'spawn'
    | 'death'
    | 'aggro'
    | 'leash'
    | 'reset'
    | 'attack'
    | 'reward'
    | 'rule'
    | 'rule-skipped'
    | 'zone-enter'
    | 'zone-exit'
    | 'message'
    | 'match-end'
    | 'interact'
    | 'blocked'
    | 'path'
    | 'respawn';
  text: string;
  subjectId?: string;
  otherId?: string;
  ruleId?: string;
}

export type SimCommand =
  | { type: 'move'; x: number; y: number }
  | { type: 'attack'; targetId: string }
  | { type: 'interact'; entityId: string }
  | { type: 'buy'; vendorId: string; itemId: string }
  | { type: 'stop' };

interface MonsterSpawner {
  entity: BuildEntity;
  pending: { at: number; index: number }[];
}

interface MinionSpawner {
  entity: BuildEntity;
  nextWave: number;
  waves: number;
}

const num = (props: BuildProp[], key: string, fallback: number): number => {
  const v = propValue(props, key);
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
};
const str = (props: BuildProp[], key: string, fallback: string): string => {
  const v = propValue(props, key);
  return typeof v === 'string' ? v : fallback;
};
const bool = (props: BuildProp[], key: string, fallback: boolean): boolean => {
  const v = propValue(props, key);
  return typeof v === 'boolean' ? v : fallback;
};

function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export interface SimulationOptions {
  seed?: number;
  registry?: Registry;
  cellSize?: number;
  /** Team of the controlled player; defaults to the team of the first player spawn. */
  playerTeam?: string;
}

export class Simulation {
  readonly manifest: BuildManifest;
  readonly nav: NavGrid;
  readonly units: SimUnit[] = [];
  readonly log: SimEvent[] = [];
  readonly messages: { t: number; text: string }[] = [];
  time = 0;
  ended: { winner: string; t: number } | null = null;
  playerId: string | null = null;

  private rng: () => number;
  private registry: Registry;
  private monsterSpawners: MonsterSpawner[] = [];
  private minionSpawners: MinionSpawner[] = [];
  private respawnQueue: { at: number; unitId: string }[] = [];
  private chestReadyAt = new Map<string, number>();
  private zoneTris: { zone: BuildZone; tris: Vec2[][] }[] = [];
  private firedTimeRules = new Map<string, number>();
  private warnedRules = new Set<string>();
  private nextUnit = 1;
  private pendingRespawnOverride = new Map<string, number>();

  constructor(manifest: BuildManifest, options: SimulationOptions = {}) {
    this.manifest = manifest;
    this.rng = createRng(options.seed ?? 1);
    this.registry = options.registry ?? defaultRegistry;
    this.nav = NavGrid.fromManifest(manifest, options.cellSize ?? 0.5);
    for (const z of manifest.zones) {
      const tris: Vec2[][] = [];
      for (let i = 0; i < z.triangles.length; i += 3) {
        tris.push([0, 1, 2].map((k) => {
          const vi = z.triangles[i + k] * 3;
          return fromEngine({ x: z.vertices[vi], z: z.vertices[vi + 2] }, manifest.mapHeight);
        }));
      }
      this.zoneTris.push({ zone: z, tris });
    }
    this.setup(options.playerTeam);
  }

  // ------------------------------------------------------------------ setup

  private entityPos(e: BuildEntity): Vec2 {
    return fromEngine(e.position, this.manifest.mapHeight);
  }

  private setup(playerTeam?: string): void {
    const spawns = this.manifest.entities.filter((e) => e.typeId === 'player-spawn');
    const spawn = (playerTeam && spawns.find((s) => s.team === playerTeam)) || spawns[0];
    if (spawn) {
      const pl = this.manifest.player;
      const u = this.makeUnit('player', spawn, {
        name: 'Player',
        team: spawn.team || playerTeam || 'player',
        maxHp: pl.maxHp,
        damage: pl.damage,
        attackRange: pl.attackRange,
        attackSpeed: pl.attackSpeed,
        moveSpeed: pl.moveSpeed,
        radius: pl.radius,
      });
      this.playerId = u.id;
      this.addUnit(u, 'Player spawned');
    }
    for (const e of this.manifest.entities) {
      if (e.typeId === 'monster' || e.typeId === 'boss') {
        const count = Math.max(1, Math.round(num(e.props, 'spawnCount', 1)));
        const at = num(e.props, 'initialSpawnTime', 0);
        this.monsterSpawners.push({ entity: e, pending: Array.from({ length: count }, (_, index) => ({ at, index })) });
      } else if (e.typeId === 'minion-spawner') {
        this.minionSpawners.push({ entity: e, nextWave: num(e.props, 'firstWaveTime', 5), waves: 0 });
      } else if (e.typeId === 'turret' || e.typeId === 'structure') {
        const u = this.makeUnit(e.typeId, e, {});
        this.addUnit(u);
      } else if (e.typeId === 'treasure-chest') {
        this.chestReadyAt.set(e.id, 0);
      }
    }
    this.processSpawners();
  }

  private makeUnit(kind: UnitKind, e: BuildEntity, o: Partial<SimUnit>): SimUnit {
    const p = e.props;
    const pos = this.entityPos(e);
    const u: SimUnit = {
      id: `u${this.nextUnit++}`,
      kind,
      entityId: e.id,
      templateId: e.templateId,
      name: e.name,
      team: e.team,
      pos: { ...pos },
      home: { ...pos },
      radius: kind === 'structure' ? num(p, 'footprint', e.radius) : kind === 'turret' ? e.radius : 0.5,
      hp: 0,
      maxHp: num(p, 'maxHp', 100),
      damage: num(p, 'damage', 10),
      armor: num(p, 'armor', 0),
      attackRange: num(p, 'attackRange', 2),
      attackSpeed: num(p, 'attackSpeed', 1),
      moveSpeed: kind === 'turret' || kind === 'structure' ? 0 : num(p, 'moveSpeed', 3.5),
      aggroRange: num(p, 'aggroRange', kind === 'turret' ? num(p, 'attackRange', 8) : 6),
      leashRange: num(p, 'leashRange', 14),
      aggression: str(p, 'aggression', kind === 'turret' ? 'aggressive' : 'aggressive'),
      targetPriority: str(p, 'targetPriority', 'closest'),
      resetOnLeash: bool(p, 'resetOnLeash', true),
      destructible: bool(p, 'destructible', true),
      xpReward: num(p, 'xpReward', 0),
      goldReward: num(p, 'goldReward', 0),
      lootTableId: str(p, 'lootTableId', ''),
      alive: true,
      state: 'idle',
      targetId: null,
      path: [],
      pathAge: 0,
      attackCooldown: 0,
      lastAttackerId: null,
      lanePoints: [],
      laneIndex: 0,
      buffs: [],
      gold: 0,
      xp: 0,
      inventory: [],
      currencies: {},
      zones: [],
      spawnerId: e.id,
      ...o,
    };
    if (kind === 'structure') u.damage = 0;
    u.hp = u.maxHp;
    return u;
  }

  private addUnit(u: SimUnit, text?: string): void {
    this.units.push(u);
    this.emit({ kind: 'spawn', text: text ?? `${u.name} spawned.`, subjectId: u.id });
    this.fireRules('entity.spawned', { subject: u });
  }

  // ------------------------------------------------------------------ public API

  unit(id: string | null | undefined): SimUnit | undefined {
    return id ? this.units.find((u) => u.id === id) : undefined;
  }

  get player(): SimUnit | undefined {
    return this.unit(this.playerId);
  }

  issue(cmd: SimCommand): string | null {
    const pl = this.player;
    if (!pl || !pl.alive || this.ended) return 'The player cannot act right now.';
    switch (cmd.type) {
      case 'move': {
        const path = this.nav.findPath(pl.pos, { x: cmd.x, y: cmd.y });
        if (!path) {
          this.emit({ kind: 'path', text: `No walkable route to (${cmd.x.toFixed(1)}, ${cmd.y.toFixed(1)}).`, subjectId: pl.id });
          return 'No walkable route there.';
        }
        pl.path = path;
        pl.state = 'moving';
        pl.targetId = null;
        return null;
      }
      case 'attack': {
        const t = this.unit(cmd.targetId);
        if (!t || !t.alive) return 'Nothing to attack there.';
        if (t.team && t.team === pl.team) return 'That unit is on your team.';
        if (distance(pl.pos, t.pos) > this.reach(pl, t) && !this.nav.findPath(pl.pos, t.pos)) {
          this.emit({ kind: 'path', text: `No walkable route to ${t.name}.`, subjectId: pl.id, otherId: t.id });
          return `${t.name} cannot be reached from here: no walkable route.`;
        }
        pl.targetId = t.id;
        pl.state = 'chasing';
        pl.path = [];
        return null;
      }
      case 'stop':
        pl.path = [];
        pl.state = 'idle';
        pl.targetId = null;
        return null;
      case 'interact':
        return this.interact(pl, cmd.entityId);
      case 'buy':
        return this.buy(pl, cmd.vendorId, cmd.itemId);
    }
  }

  step(dt = 0.05): void {
    if (this.ended) return;
    this.time = Math.round((this.time + dt) * 1e6) / 1e6;
    this.processSpawners();
    this.processRespawns();
    this.processTimeRules();
    for (const u of [...this.units]) {
      if (!u.alive) continue;
      u.buffs = u.buffs.filter((b) => b.until > this.time);
      u.attackCooldown = Math.max(0, u.attackCooldown - dt);
      switch (u.kind) {
        case 'player':
          this.updatePlayer(u, dt);
          break;
        case 'monster':
        case 'boss':
          this.updateMonster(u, dt);
          break;
        case 'minion':
          this.updateMinion(u, dt);
          break;
        case 'turret':
          this.updateTurret(u);
          break;
        default:
          break;
      }
    }
    this.updateZones(dt);
  }

  run(seconds: number, dt = 0.05): void {
    const steps = Math.round(seconds / dt);
    for (let i = 0; i < steps && !this.ended; i++) this.step(dt);
  }

  /** Plain-language history of one unit (rule debugging). */
  explain(unitId: string): SimEvent[] {
    return this.log.filter((e) => e.subjectId === unitId || e.otherId === unitId);
  }

  // ------------------------------------------------------------------ spawning

  private processSpawners(): void {
    for (const s of this.monsterSpawners) {
      const due = s.pending.filter((p) => p.at <= this.time);
      if (!due.length) continue;
      s.pending = s.pending.filter((p) => p.at > this.time);
      for (const d of due) {
        const kind: UnitKind = s.entity.typeId === 'boss' ? 'boss' : 'monster';
        const u = this.makeUnit(kind, s.entity, {});
        const count = Math.max(1, Math.round(num(s.entity.props, 'spawnCount', 1)));
        if (count > 1) {
          const a = (d.index / count) * Math.PI * 2;
          const off = { x: s.entity.position.x + Math.cos(a) * 1.2, y: 0 };
          const home = this.nav.nearestWalkable({ x: off.x, y: this.entityPos(s.entity).y + Math.sin(a) * 1.2 }, 8) ?? u.home;
          u.home = { ...home };
          u.pos = { ...home };
        } else {
          const home = this.nav.nearestWalkable(u.home, 8) ?? u.home;
          u.home = { ...home };
          u.pos = { ...home };
        }
        u.name = count > 1 ? `${s.entity.name} ${d.index + 1}` : s.entity.name;
        this.addUnit(u);
      }
    }
    for (const s of this.minionSpawners) {
      if (this.time < s.nextWave) continue;
      s.waves++;
      s.nextWave += Math.max(1, num(s.entity.props, 'waveInterval', 30));
      const pathId = str(s.entity.props, 'pathId', '');
      const path = this.manifest.paths.find((p) => p.id === pathId);
      const lane = path ? path.points.map((p) => fromEngine(p, this.manifest.mapHeight)) : [];
      const count = Math.max(1, Math.round(num(s.entity.props, 'minionsPerWave', 3)));
      for (let i = 0; i < count; i++) {
        const u = this.makeUnit('minion', s.entity, {
          name: `${s.entity.team || 'Neutral'} minion ${s.waves}.${i + 1}`,
          maxHp: num(s.entity.props, 'minionHp', 300),
          damage: num(s.entity.props, 'minionDamage', 12),
          moveSpeed: num(s.entity.props, 'minionSpeed', 3.2),
          attackRange: num(s.entity.props, 'minionAttackRange', 1.8),
          aggroRange: num(s.entity.props, 'minionAggroRange', 6),
          armor: 0,
          attackSpeed: 1,
          xpReward: num(s.entity.props, 'xpReward', 20),
          goldReward: num(s.entity.props, 'goldReward', 15),
          lanePoints: lane,
          laneIndex: 0,
        });
        const start = this.entityPos(s.entity);
        const off = this.nav.nearestWalkable({ x: start.x + (i - (count - 1) / 2) * 0.9, y: start.y }, 8) ?? start;
        u.pos = { ...off };
        u.home = { ...off };
        u.state = lane.length ? 'lane' : 'idle';
        if (!lane.length && i === 0) this.emit({ kind: 'path', text: `${s.entity.name} has no path, so its minions stand still.`, subjectId: u.id });
        this.addUnit(u, i === 0 ? `${s.entity.name} sent wave ${s.waves} (${count} minions).` : `${u.name} spawned.`);
      }
    }
  }

  private processRespawns(): void {
    const due = this.respawnQueue.filter((r) => r.at <= this.time);
    if (!due.length) return;
    this.respawnQueue = this.respawnQueue.filter((r) => r.at > this.time);
    for (const r of due) {
      const u = this.unit(r.unitId);
      if (!u) continue;
      u.alive = true;
      u.hp = u.maxHp;
      u.state = 'idle';
      u.targetId = null;
      u.path = [];
      u.buffs = [];
      if (u.kind === 'player') {
        const spawn = this.manifest.entities.find((e) => e.typeId === 'player-spawn' && e.team === u.team) ?? this.manifest.entities.find((e) => e.typeId === 'player-spawn');
        if (spawn) u.pos = this.nav.nearestWalkable(this.entityPos(spawn), 8) ?? this.entityPos(spawn);
      } else u.pos = { ...u.home };
      this.emit({ kind: 'respawn', text: `${u.name} respawned.`, subjectId: u.id });
      this.fireRules('entity.spawned', { subject: u });
    }
  }

  private processTimeRules(): void {
    for (const r of this.manifest.rules) {
      if (r.triggerType !== 'match.time') continue;
      const at = num(r.triggerProps, 'seconds', 0);
      const every = num(r.triggerProps, 'repeatEvery', 0);
      const last = this.firedTimeRules.get(r.id);
      const next = last === undefined ? at : every > 0 ? last + every : Infinity;
      if (this.time + 1e-9 >= next) {
        this.firedTimeRules.set(r.id, next);
        this.runRule(r, {});
      }
    }
  }

  // ------------------------------------------------------------------ movement & combat

  private speed(u: SimUnit): number {
    return this.statWithBuffs(u, 'moveSpeed', u.moveSpeed);
  }

  private statWithBuffs(u: SimUnit, stat: string, base: number): number {
    let v = base;
    for (const b of u.buffs) if (b.stat === stat) v = b.mode === 'percent' ? v * (1 + b.amount) : v + b.amount;
    return Math.max(0, v);
  }

  private moveAlongPath(u: SimUnit, dt: number): boolean {
    let budget = this.speed(u) * dt;
    while (budget > 0 && u.path.length) {
      const next = u.path[0];
      const d = distance(u.pos, next);
      if (d <= budget) {
        const prev = { ...u.pos };
        u.pos = { ...next };
        if (!this.canStand(u, prev)) return false;
        u.path.shift();
        budget -= d;
      } else {
        const prev = { ...u.pos };
        u.pos = { x: u.pos.x + ((next.x - u.pos.x) / d) * budget, y: u.pos.y + ((next.y - u.pos.y) / d) * budget };
        if (!this.canStand(u, prev)) return false;
        budget = 0;
      }
    }
    return u.path.length === 0;
  }

  /** Restricted zones push units back. Returns false (and restores position) when blocked. */
  private canStand(u: SimUnit, prev: Vec2): boolean {
    for (const { zone, tris } of this.zoneTris) {
      if (zone.zoneType !== 'restricted') continue;
      const allowed = str(zone.props, 'allowedTeam', '');
      if (!allowed || u.team === allowed) continue;
      if (this.inTris(u.pos, tris) && !this.inTris(prev, tris)) {
        u.pos = prev;
        u.path = [];
        if (u.state === 'moving') u.state = 'idle';
        this.emit({ kind: 'blocked', text: `${u.name} cannot enter ${zone.name}: only team ${allowed} may enter.`, subjectId: u.id });
        return false;
      }
    }
    return true;
  }

  private moveToward(u: SimUnit, target: Vec2, dt: number): void {
    u.pathAge += dt;
    const last = u.path[u.path.length - 1];
    if (!last || u.pathAge > 0.5 || distance(last, target) > 1) {
      u.pathAge = 0;
      u.path = this.nav.findPath(u.pos, target) ?? [];
    }
    this.moveAlongPath(u, dt);
  }

  private isEnemy(a: SimUnit, b: SimUnit): boolean {
    if (!b.alive || a.id === b.id) return false;
    if (b.kind === 'structure' && !b.destructible) return false;
    const neutralA = a.kind === 'monster' || a.kind === 'boss';
    const neutralB = b.kind === 'monster' || b.kind === 'boss';
    if (neutralA) return b.kind === 'player' || b.id === a.lastAttackerId;
    if (neutralB) return a.kind === 'player';
    return !!a.team && !!b.team && a.team !== b.team;
  }

  private reach(a: SimUnit, b: SimUnit): number {
    return a.attackRange + b.radius;
  }

  private tryAttack(a: SimUnit, t: SimUnit): void {
    if (a.attackCooldown > 0 || a.damage <= 0) return;
    a.attackCooldown = 1 / Math.max(0.05, this.statWithBuffs(a, 'attackSpeed', a.attackSpeed));
    const dmg = this.statWithBuffs(a, 'damage', a.damage);
    this.applyDamage(t, dmg, a, false);
  }

  private inSafeZone(u: SimUnit): BuildZone | undefined {
    if (u.kind !== 'player') return undefined;
    for (const { zone, tris } of this.zoneTris) {
      if (zone.zoneType !== 'safe') continue;
      const team = str(zone.props, 'protectedTeam', '');
      if (team && team !== u.team) continue;
      if (this.inTris(u.pos, tris)) return zone;
    }
    return undefined;
  }

  applyDamage(t: SimUnit, amount: number, source: SimUnit | null, ignoreArmor: boolean): void {
    if (!t.alive) return;
    if (t.kind === 'structure' && !t.destructible) return;
    const safe = this.inSafeZone(t);
    if (safe) {
      if (source && !this.log.some((e) => e.kind === 'blocked' && e.subjectId === t.id && this.time - e.t < 1)) {
        this.emit({ kind: 'blocked', text: `${t.name} took no damage from ${source.name}: inside safe zone ${safe.name}.`, subjectId: t.id, otherId: source.id });
      }
      return;
    }
    const armor = ignoreArmor ? 0 : this.statWithBuffs(t, 'armor', t.armor);
    const dealt = (amount * 100) / (100 + armor);
    t.hp -= dealt;
    if (source) {
      t.lastAttackerId = source.id;
      if ((t.kind === 'monster' || t.kind === 'boss') && t.state === 'idle' && t.aggression !== 'passive') {
        t.targetId = source.id;
        t.state = 'chasing';
        this.emit({ kind: 'aggro', text: `${t.name} fights back against ${source.name}.`, subjectId: t.id, otherId: source.id });
      }
    }
    if (t.hp <= 0) this.kill(t, source);
  }

  private kill(t: SimUnit, killer: SimUnit | null): void {
    t.hp = 0;
    t.alive = false;
    t.state = 'dead';
    t.path = [];
    t.targetId = null;
    this.emit({ kind: 'death', text: `${t.name} died${killer ? ` (killed by ${killer.name})` : ''}.`, subjectId: t.id, otherId: killer?.id });
    if (killer && killer.kind === 'player') {
      if (t.goldReward > 0) this.giveCurrency(killer, 'gold', t.goldReward, `for killing ${t.name}`);
      if (t.xpReward > 0) {
        killer.xp += t.xpReward;
        this.emit({ kind: 'reward', text: `${killer.name} gained ${t.xpReward} experience for killing ${t.name}.`, subjectId: killer.id, otherId: t.id });
      }
      if (t.lootTableId) this.rollLoot(t.lootTableId, killer);
    }
    this.pendingRespawnOverride.delete(t.id);
    this.fireRules('entity.died', { subject: t, killer: killer ?? undefined });
    if (t.kind === 'player') this.fireRules('player.died', { subject: t, killer: killer ?? undefined });
    if (this.ended) return;
    if (t.kind === 'monster' || t.kind === 'boss' || t.kind === 'player') {
      const override = this.pendingRespawnOverride.get(t.id);
      const delay = override ?? (t.kind === 'player' ? this.manifest.player.respawnTime : num(this.spawnerProps(t), 'respawnTime', 60));
      if (delay > 0) this.respawnQueue.push({ at: this.time + delay, unitId: t.id });
      else this.emit({ kind: 'respawn', text: `${t.name} will not respawn (respawn time is 0).`, subjectId: t.id });
    }
  }

  private spawnerProps(u: SimUnit): BuildProp[] {
    return this.manifest.entities.find((e) => e.id === u.spawnerId)?.props ?? [];
  }

  private pickTarget(u: SimUnit, range: number, center: Vec2, filter?: (t: SimUnit) => boolean): SimUnit | undefined {
    const candidates = this.units.filter((t) => this.isEnemy(u, t) && distance(center, t.pos) <= range + t.radius && (!filter || filter(t)));
    if (!candidates.length) return undefined;
    if (u.targetPriority === 'lowest-hp') return candidates.sort((a, b) => a.hp - b.hp)[0];
    if (u.targetPriority === 'first-attacker' && u.lastAttackerId) {
      const f = candidates.find((c) => c.id === u.lastAttackerId);
      if (f) return f;
    }
    if (u.targetPriority === 'minions-first') {
      const minions = candidates.filter((c) => c.kind === 'minion');
      if (minions.length) return minions.sort((a, b) => distance(u.pos, a.pos) - distance(u.pos, b.pos))[0];
    }
    return candidates.sort((a, b) => distance(u.pos, a.pos) - distance(u.pos, b.pos))[0];
  }

  private updatePlayer(u: SimUnit, dt: number): void {
    if (u.state === 'moving') {
      if (this.moveAlongPath(u, dt)) u.state = 'idle';
    } else if (u.state === 'chasing') {
      const t = this.unit(u.targetId);
      if (!t || !t.alive) {
        u.state = 'idle';
        u.targetId = null;
        return;
      }
      if (distance(u.pos, t.pos) <= this.reach(u, t)) {
        u.path = [];
        this.tryAttack(u, t);
      } else this.moveToward(u, t.pos, dt);
    }
  }

  private updateMonster(u: SimUnit, dt: number): void {
    const fromHome = distance(u.pos, u.home);
    if (u.state === 'returning') {
      if (!u.path.length) u.path = this.nav.findPath(u.pos, u.home) ?? [];
      const arrived = this.moveAlongPath(u, dt) || distance(u.pos, u.home) < 0.3;
      if (arrived) {
        u.state = 'idle';
        u.path = [];
        if (u.resetOnLeash && u.hp < u.maxHp) {
          u.hp = u.maxHp;
          this.emit({ kind: 'reset', text: `${u.name} returned home and healed to full HP.`, subjectId: u.id });
        }
      }
      return;
    }
    if (u.state === 'chasing') {
      const t = this.unit(u.targetId);
      if (fromHome > u.leashRange) {
        this.emit({
          kind: 'leash',
          text: `${u.name} stopped chasing ${t?.name ?? 'its target'}: it was ${fromHome.toFixed(1)} m from home (leash range ${u.leashRange} m).`,
          subjectId: u.id,
          otherId: t?.id,
        });
        u.state = 'returning';
        u.targetId = null;
        u.path = [];
        return;
      }
      if (!t || !t.alive) {
        u.targetId = null;
        u.state = fromHome > 0.5 ? 'returning' : 'idle';
        u.path = [];
        return;
      }
      if (distance(u.pos, t.pos) <= this.reach(u, t)) {
        u.path = [];
        this.tryAttack(u, t);
      } else this.moveToward(u, t.pos, dt);
      return;
    }
    // idle
    if (u.aggression !== 'aggressive') return;
    const t = this.pickTarget(u, u.aggroRange, u.pos, (c) => distance(u.home, c.pos) <= u.leashRange);
    if (t) {
      u.targetId = t.id;
      u.state = 'chasing';
      this.emit({
        kind: 'aggro',
        text: `${u.name} attacks ${t.name}: it came within ${distance(u.pos, t.pos).toFixed(1)} m (aggro range ${u.aggroRange} m).`,
        subjectId: u.id,
        otherId: t.id,
      });
    }
  }

  private updateMinion(u: SimUnit, dt: number): void {
    const current = this.unit(u.targetId);
    if (current && (!current.alive || distance(u.pos, current.pos) > u.aggroRange * 1.6)) {
      u.targetId = null;
      u.state = u.lanePoints.length ? 'lane' : 'idle';
      u.path = [];
    }
    if (!u.targetId) {
      const t = this.pickTarget(u, u.aggroRange, u.pos);
      if (t) {
        u.targetId = t.id;
        u.state = 'chasing';
        u.path = [];
      }
    }
    const t = this.unit(u.targetId);
    if (t) {
      if (distance(u.pos, t.pos) <= this.reach(u, t)) {
        u.path = [];
        this.tryAttack(u, t);
      } else this.moveToward(u, t.pos, dt);
      return;
    }
    if (u.state === 'lane' && u.laneIndex < u.lanePoints.length) {
      const wp = u.lanePoints[u.laneIndex];
      if (distance(u.pos, wp) < 1.0) {
        u.laneIndex++;
        u.path = [];
        if (u.laneIndex >= u.lanePoints.length) {
          u.state = 'idle';
          this.emit({ kind: 'path', text: `${u.name} reached the end of its path.`, subjectId: u.id });
        }
        return;
      }
      if (!u.path.length) {
        const p = this.nav.findPath(u.pos, wp);
        if (!p) {
          this.emit({ kind: 'path', text: `${u.name} cannot reach point ${u.laneIndex + 1} of its path: no walkable route. It skips that point.`, subjectId: u.id });
          u.laneIndex++;
          return;
        }
        u.path = p;
      }
      this.moveAlongPath(u, dt);
    }
  }

  private updateTurret(u: SimUnit): void {
    let t = this.unit(u.targetId);
    if (!t || !t.alive || distance(u.pos, t.pos) > u.attackRange + t.radius) {
      t = this.pickTarget(u, u.attackRange, u.pos);
      u.targetId = t?.id ?? null;
    }
    if (t) this.tryAttack(u, t);
  }

  // ------------------------------------------------------------------ zones

  private inTris(p: Vec2, tris: Vec2[][]): boolean {
    for (const [a, b, c] of tris) {
      const d1 = (p.x - b.x) * (a.y - b.y) - (a.x - b.x) * (p.y - b.y);
      const d2 = (p.x - c.x) * (b.y - c.y) - (b.x - c.x) * (p.y - c.y);
      const d3 = (p.x - a.x) * (c.y - a.y) - (c.x - a.x) * (p.y - a.y);
      const neg = d1 < 0 || d2 < 0 || d3 < 0;
      const pos = d1 > 0 || d2 > 0 || d3 > 0;
      if (!(neg && pos)) return true;
    }
    return false;
  }

  zonesAt(p: Vec2): BuildZone[] {
    return this.zoneTris.filter((z) => this.inTris(p, z.tris)).map((z) => z.zone);
  }

  private updateZones(dt: number): void {
    for (const u of this.units) {
      if (!u.alive) continue;
      const now = this.zonesAt(u.pos).map((z) => z.id);
      for (const id of now) {
        if (!u.zones.includes(id)) {
          const zone = this.manifest.zones.find((z) => z.id === id)!;
          if (u.kind === 'player') this.emit({ kind: 'zone-enter', text: `${u.name} entered ${zone.name}.`, subjectId: u.id });
          this.fireRules('zone.entered', { subject: u, zone });
        }
      }
      for (const id of u.zones) {
        if (!now.includes(id)) {
          const zone = this.manifest.zones.find((z) => z.id === id)!;
          if (u.kind === 'player') this.emit({ kind: 'zone-exit', text: `${u.name} left ${zone.name}.`, subjectId: u.id });
          this.fireRules('zone.exited', { subject: u, zone });
        }
      }
      u.zones = now;
      for (const id of now) {
        const zone = this.manifest.zones.find((z) => z.id === id)!;
        if (zone.zoneType === 'healing') {
          const team = str(zone.props, 'team', '');
          if (!team || team === u.team) u.hp = Math.min(u.maxHp, u.hp + num(zone.props, 'healPerSecond', 40) * dt);
        }
      }
    }
  }

  // ------------------------------------------------------------------ interaction

  private interact(pl: SimUnit, entityId: string): string | null {
    const e = this.manifest.entities.find((x) => x.id === entityId);
    if (!e) return 'Nothing to interact with.';
    const range = num(e.props, 'interactionRange', 2);
    const d = distance(pl.pos, this.entityPos(e));
    if (d > range + 0.5) return `Too far away (${d.toFixed(1)} m, need ${range} m).`;
    this.emit({ kind: 'interact', text: `${pl.name} used ${e.name}.`, subjectId: pl.id });
    switch (e.typeId) {
      case 'npc':
        this.say(`${e.name}: ${str(e.props, 'dialogue', '...')}`);
        break;
      case 'interaction-point': {
        const m = str(e.props, 'message', '');
        if (m) this.say(m);
        break;
      }
      case 'treasure-chest': {
        const ready = this.chestReadyAt.get(e.id) ?? 0;
        if (ready === Infinity || this.time < ready) return 'The chest is empty right now.';
        const gold = num(e.props, 'goldReward', 0);
        if (gold > 0) this.giveCurrency(pl, 'gold', gold, `from ${e.name}`);
        const lt = str(e.props, 'lootTableId', '');
        if (lt) this.rollLoot(lt, pl);
        const refill = num(e.props, 'respawnTime', 0);
        this.chestReadyAt.set(e.id, refill > 0 ? this.time + refill : Infinity);
        break;
      }
      case 'portal': {
        const target = this.manifest.entities.find((x) => x.id === str(e.props, 'targetEntityId', ''));
        if (!target) return 'This portal has no destination.';
        const dest = this.nav.nearestWalkable(this.entityPos(target), 10);
        if (!dest) return 'The destination is not walkable.';
        pl.pos = { ...dest };
        pl.path = [];
        pl.state = 'idle';
        this.emit({ kind: 'interact', text: `${pl.name} travelled through ${e.name} to ${target.name}.`, subjectId: pl.id });
        break;
      }
      case 'vendor': {
        const items = (propValue(e.props, 'inventory') as string[] | undefined) ?? [];
        const names = items.map((id) => this.manifest.items.find((i) => i.id === id)?.name ?? id);
        this.say(names.length ? `${e.name} sells: ${names.join(', ')}.` : `${e.name} has nothing for sale.`);
        break;
      }
    }
    this.fireRules('entity.interacted', { subject: this.pseudoUnit(e), player: pl });
    return null;
  }

  private buy(pl: SimUnit, vendorId: string, itemId: string): string | null {
    const v = this.manifest.entities.find((x) => x.id === vendorId && x.typeId === 'vendor');
    if (!v) return 'No such vendor.';
    const d = distance(pl.pos, this.entityPos(v));
    if (d > num(v.props, 'interactionRange', 4) + 0.5) return 'Walk closer to the vendor first.';
    const items = (propValue(v.props, 'inventory') as string[] | undefined) ?? [];
    if (!items.includes(itemId)) return 'This vendor does not sell that item.';
    if (str(v.props, 'purchaseRestriction', 'anyone') === 'same-team' && v.team && v.team !== pl.team) return `Only team ${v.team} can buy here.`;
    const item = this.manifest.items.find((i) => i.id === itemId);
    if (!item) return 'Unknown item.';
    const price = Math.round(item.price * num(v.props, 'priceMultiplier', 1));
    const have = pl.currencies.gold ?? 0;
    if (have < price) return `Not enough gold (${have} of ${price}).`;
    pl.currencies.gold = have - price;
    pl.gold = pl.currencies.gold;
    pl.inventory.push(item.id);
    this.emit({ kind: 'reward', text: `${pl.name} bought ${item.name} for ${price} gold.`, subjectId: pl.id });
    return null;
  }

  private pseudoUnit(e: BuildEntity): SimUnit {
    return this.makeUnit('structure', e, { id: e.id, kind: e.typeId as UnitKind });
  }

  // ------------------------------------------------------------------ rewards

  private giveCurrency(u: SimUnit, currencyId: string, amount: number, why: string): void {
    u.currencies[currencyId] = (u.currencies[currencyId] ?? 0) + amount;
    if (currencyId === 'gold') u.gold = u.currencies[currencyId];
    const name = this.manifest.currencies.find((c) => c.id === currencyId)?.name ?? currencyId;
    this.emit({ kind: 'reward', text: `${u.name} received ${amount} ${name} ${why}.`, subjectId: u.id });
  }

  private rollLoot(tableId: string, to: SimUnit): void {
    const table = this.manifest.lootTables.find((l) => l.id === tableId);
    if (!table) return;
    for (const e of table.entries) {
      if (this.rng() > e.chance) continue;
      const qty = e.min + Math.floor(this.rng() * (e.max - e.min + 1));
      if (qty <= 0) continue;
      if (e.kind === 'currency') this.giveCurrency(to, e.refId, qty, `from ${table.name}`);
      else {
        for (let i = 0; i < qty; i++) to.inventory.push(e.refId);
        const name = this.manifest.items.find((i) => i.id === e.refId)?.name ?? e.refId;
        this.emit({ kind: 'reward', text: `${to.name} received ${qty} x ${name} from ${table.name}.`, subjectId: to.id });
      }
    }
  }

  private say(text: string): void {
    this.messages.push({ t: this.time, text });
    this.emit({ kind: 'message', text });
  }

  private emit(e: Omit<SimEvent, 't'>): void {
    this.log.push({ t: this.time, ...e });
  }

  // ------------------------------------------------------------------ rules

  private fireRules(trigger: string, ctx: RuleContext): void {
    for (const r of this.manifest.rules) if (r.triggerType === trigger) this.runRule(r, ctx);
  }

  private subjectMatches(r: BuildRule, ctx: RuleContext): boolean {
    const want = str(r.triggerProps, 'subjectType', 'any');
    if (want === 'any' || !ctx.subject) return true;
    if (r.triggerType === 'entity.interacted') return ctx.subject.kind === (want as UnitKind) || this.manifest.entities.find((e) => e.id === ctx.subject?.entityId)?.typeId === want;
    return ctx.subject.kind === want;
  }

  private inScope(level: string, scopeId: string, templateId: string, ctx: RuleContext): boolean {
    switch (level) {
      case 'project':
      case 'mode':
      case 'map':
        return true;
      case 'zone': {
        if (ctx.zone) return ctx.zone.id === scopeId;
        const s = ctx.subject ?? ctx.player;
        if (!s) return false;
        const z = this.zoneTris.find((x) => x.zone.id === scopeId);
        return !!z && this.inTris(s.pos, z.tris);
      }
      case 'entity': {
        const s = ctx.subject;
        if (!s) return false;
        return (!!scopeId && (s.entityId === scopeId || s.spawnerId === scopeId)) || (!!templateId && s.templateId === templateId);
      }
      default:
        return false;
    }
  }

  private runRule(r: BuildRule, ctx: RuleContext): void {
    if (!this.subjectMatches(r, ctx)) return;
    if (r.triggerType.startsWith('zone.')) {
      const zid = str(r.triggerProps, 'zoneId', '');
      if (zid && ctx.zone?.id !== zid) return;
    }
    if (!this.inScope(r.scopeLevel, r.scopeId, r.scopeTemplateId, ctx)) return;
    for (const oid of r.overriddenBy) {
      const o = this.manifest.rules.find((x) => x.id === oid);
      if (o && this.inScope(o.scopeLevel, o.scopeId, o.scopeTemplateId, ctx)) {
        this.emit({ kind: 'rule-skipped', text: `Rule "${r.name}" was replaced here by "${o.name}".`, ruleId: r.id, subjectId: ctx.subject?.id });
        return;
      }
    }
    if (!this.supported(r)) {
      if (!this.warnedRules.has(r.id)) {
        this.warnedRules.add(r.id);
        this.emit({ kind: 'rule-skipped', text: `Rule "${r.name}" is not executable yet (${r.unsupportedReason || 'unsupported parts'}); it was not run.`, ruleId: r.id });
      }
      return;
    }
    const results = r.conditions.map((c) => {
      const v = this.checkCondition(c.type, c.props, ctx);
      return c.negate ? !v : v;
    });
    const pass = r.conditions.length === 0 || (r.conditionMode === 'all' ? results.every(Boolean) : results.some(Boolean));
    if (!pass) {
      const failed = r.conditions.filter((_, i) => !results[i]).map((c) => this.registry.condition(c.type)?.label ?? c.type);
      this.emit({ kind: 'rule-skipped', text: `Rule "${r.name}" did not run: ${failed.join(', ')} ${failed.length > 1 ? 'were' : 'was'} not true.`, ruleId: r.id, subjectId: ctx.subject?.id });
      return;
    }
    const done: string[] = [];
    for (const a of r.actions) done.push(this.runAction(a.type, a.props, ctx, r));
    this.emit({ kind: 'rule', text: `Rule "${r.name}" ran: ${done.filter(Boolean).join('; ') || 'no effect'}.`, ruleId: r.id, subjectId: ctx.subject?.id, otherId: ctx.killer?.id });
  }

  private supported(r: BuildRule): boolean {
    const t = this.registry.trigger(r.triggerType);
    if (!t?.runtime.sim) return false;
    if (r.conditions.some((c) => !this.registry.condition(c.type)?.runtime.sim)) return false;
    if (r.actions.some((a) => !this.registry.action(a.type)?.runtime.sim)) return false;
    return true;
  }

  private checkCondition(type: string, props: BuildProp[], ctx: RuleContext): boolean {
    switch (type) {
      case 'killer.isPlayer':
        return ctx.killer?.kind === 'player';
      case 'subject.team':
        return !!ctx.subject && ctx.subject.team === str(props, 'team', '');
      case 'killer.team':
        return !!ctx.killer && ctx.killer.team === str(props, 'team', '');
      case 'subject.template':
        return !!ctx.subject && ctx.subject.templateId === str(props, 'templateId', '');
      case 'random.chance':
        return this.rng() * 100 < num(props, 'percent', 50);
      case 'player.hasCurrency': {
        const p = ctx.player ?? (ctx.subject?.kind === 'player' ? ctx.subject : undefined);
        return !!p && (p.currencies[str(props, 'currencyId', 'gold')] ?? 0) >= num(props, 'amount', 0);
      }
      case 'match.timeAtLeast':
        return this.time >= num(props, 'seconds', 0);
      default:
        return false;
    }
  }

  private recipients(props: BuildProp[], ctx: RuleContext): SimUnit[] {
    const who = str(props, 'recipient', 'killer');
    switch (who) {
      case 'killer':
        return ctx.killer ? [ctx.killer] : [];
      case 'subject':
        return ctx.subject && this.unit(ctx.subject.id) ? [ctx.subject] : [];
      case 'killer-team':
        return ctx.killer ? this.units.filter((u) => u.kind === 'player' && u.team === ctx.killer!.team) : [];
      case 'all-players':
        return this.units.filter((u) => u.kind === 'player');
      default:
        return [];
    }
  }

  private target(props: BuildProp[], ctx: RuleContext): SimUnit | undefined {
    const t = str(props, 'target', 'subject');
    const u = t === 'killer' ? ctx.killer : t === 'player' ? ctx.player : ctx.subject;
    return u && this.unit(u.id) ? u : undefined;
  }

  private runAction(type: string, props: BuildProp[], ctx: RuleContext, rule: BuildRule): string {
    switch (type) {
      case 'currency.award': {
        const amount = num(props, 'amount', 0);
        const cur = str(props, 'currencyId', 'gold');
        const to = this.recipients(props, ctx);
        for (const u of to) this.giveCurrency(u, cur, amount, `(rule "${rule.name}")`);
        return to.length ? `gave ${amount} ${cur} to ${to.map((u) => u.name).join(', ')}` : 'no one to give currency to';
      }
      case 'xp.grant': {
        const amount = num(props, 'amount', 0);
        const to = this.recipients(props, ctx);
        for (const u of to) u.xp += amount;
        return to.length ? `granted ${amount} experience to ${to.map((u) => u.name).join(', ')}` : 'no one to grant experience to';
      }
      case 'loot.roll': {
        const to = this.recipients(props, ctx);
        for (const u of to) this.rollLoot(str(props, 'lootTableId', ''), u);
        return `rolled loot for ${to.map((u) => u.name).join(', ') || 'no one'}`;
      }
      case 'buff.apply': {
        const u = this.target(props, ctx);
        const b = this.manifest.buffs.find((x) => x.id === str(props, 'buffId', ''));
        if (!u || !b) return 'no buff target';
        u.buffs.push({ buffId: b.id, stat: b.stat, amount: b.amount, mode: b.mode, until: this.time + b.duration });
        return `applied ${b.name} to ${u.name} for ${b.duration} s`;
      }
      case 'unit.heal': {
        const u = this.target(props, ctx);
        if (!u) return 'no one to heal';
        u.hp = Math.min(u.maxHp, u.hp + num(props, 'amount', 0));
        return `healed ${u.name}`;
      }
      case 'unit.damage': {
        const u = this.target(props, ctx);
        if (!u) return 'no one to damage';
        this.applyDamage(u, num(props, 'amount', 0), null, true);
        return `damaged ${u.name}`;
      }
      case 'respawn.schedule': {
        if (!ctx.subject) return '';
        const delay = num(props, 'delay', 30);
        // applies to the death being processed: replace the pending respawn
        const pending = this.respawnQueue.find((q) => q.unitId === ctx.subject!.id);
        if (pending) pending.at = this.time + delay;
        else this.pendingRespawnOverride.set(ctx.subject.id, delay);
        return `${ctx.subject.name} will respawn after ${delay} s`;
      }
      case 'message.show': {
        const text = str(props, 'text', '');
        this.say(text);
        return `showed "${text}"`;
      }
      case 'entity.spawn': {
        const tplId = str(props, 'templateId', '');
        const count = Math.max(1, Math.round(num(props, 'count', 1)));
        const at = str(props, 'at', 'subject') === 'zone-center' && ctx.zone ? fromEngine(ctx.zone.center, this.manifest.mapHeight) : ctx.subject?.pos ?? ctx.player?.pos;
        const source = this.manifest.entities.find((e) => e.templateId === tplId && (e.typeId === 'monster' || e.typeId === 'boss'));
        if (!at || !source) return 'could not spawn (template must be used by a placed monster or boss)';
        for (let i = 0; i < count; i++) {
          const u = this.makeUnit(source.typeId === 'boss' ? 'boss' : 'monster', source, {});
          const p = this.nav.nearestWalkable({ x: at.x + i * 0.8, y: at.y }, 8) ?? at;
          u.pos = { ...p };
          u.home = { ...p };
          u.spawnerId = '';
          this.addUnit(u, `${u.name} was spawned by rule "${rule.name}".`);
        }
        return `spawned ${count} x ${source.name}`;
      }
      case 'match.end': {
        const mode = str(props, 'winner', 'killer-team');
        let winner = '';
        if (mode === 'killer-team') winner = ctx.killer?.team ?? '';
        else {
          const loser = ctx.subject?.team ?? '';
          winner = this.manifest.teams.find((t) => t.id !== loser)?.id ?? '';
        }
        const name = this.manifest.teams.find((t) => t.id === winner)?.name ?? (winner || 'Nobody');
        this.ended = { winner, t: this.time };
        this.say(`${name} wins!`);
        this.emit({ kind: 'match-end', text: `The match ended. Winner: ${name}.`, ruleId: rule.id });
        return `ended the match (winner: ${name})`;
      }
      default:
        return `skipped unsupported action ${type}`;
    }
  }
}

interface RuleContext {
  subject?: SimUnit;
  killer?: SimUnit;
  player?: SimUnit;
  zone?: BuildZone;
}

export type { PropertyValue };
