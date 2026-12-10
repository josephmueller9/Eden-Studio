/**
 * Standardized, isolated test environments.
 *
 * - The Art Direction Playground: identical representative assets (character spawn, monster,
 *   vegetation, water, structures, turret) so visual profiles can be compared fairly.
 * - Test arenas: small maps that exercise one system at a time (navigation, monsters, minions)
 *   without touching the developer's project.
 *
 * These projects are generated, never saved into the developer's project. They reuse the
 * developer's player experience and visual profile where relevant.
 */
import type { EdenProject, PlayerExperienceConfig, VisualProfile } from './schema.js';
import { createProject, defaultVisualProfile } from './defaults.js';
import { enableSystem } from './questions.js';
import { createPath, createZone, paintArea, placeEntity } from './edit.js';
import { ellipsePolygon, rectPolygon } from './geometry.js';
import { createRule } from './rules.js';
import { hashString, withDeterministicIds } from './ids.js';

export type ArenaId = 'art-playground' | 'navigation' | 'monsters' | 'minions' | 'team-game';

export const ARENAS: { id: ArenaId; name: string; description: string }[] = [
  { id: 'art-playground', name: 'Art direction playground', description: 'Character, monster, trees, water, structures and a turret under your lighting and shading.' },
  { id: 'navigation', name: 'Navigation and collision', description: 'Walls, a narrow gap, water and blocking structures to test movement and pathfinding.' },
  { id: 'monsters', name: 'Monster camp', description: 'A monster camp to test aggro, leash, reset, death, rewards and respawn.' },
  { id: 'minions', name: 'Lane and minions', description: 'Two minion spawners on one lane with turrets to test waves, path following and combat.' },
  {
    id: 'team-game',
    name: 'Team game',
    description: '3 heroes per team (you and bots), fog of war, brush, lanterns, dropped gold, a boss arena with helper gold, a boss that gives a team shop discount, and kill credit.',
  },
];

function baseArena(name: string, size: number, pe?: PlayerExperienceConfig, visual?: VisualProfile): EdenProject {
  const p = createProject(name, new Date('2026-01-01T00:00:00Z'));
  p.id = `arena_${name.toLowerCase().replace(/[^a-z]+/g, '-')}`;
  enableSystem(p, 'map-designer');
  enableSystem(p, 'teams');
  enableSystem(p, 'progression');
  const map = p.maps[0];
  map.name = name;
  map.width = size;
  map.height = size;
  map.symmetry.origin = { x: size / 2, y: size / 2 };
  if (pe) p.playerExperience = JSON.parse(JSON.stringify(pe));
  p.playerExperience.configured = true;
  const v = visual ? JSON.parse(JSON.stringify(visual)) : defaultVisualProfile();
  p.visualProfiles = [v];
  p.activeVisualProfileId = v.id;
  paintArea(p, map, [rectPolygon(0, 0, size, size)], { kind: 'category', categoryId: 'cat_walkable' });
  return p;
}

/** Arenas use deterministic ids so regenerating them (for example in Unity) never duplicates objects. */
export function createArena(id: ArenaId, opts: { player?: PlayerExperienceConfig; visual?: VisualProfile } = {}): EdenProject {
  return withDeterministicIds(parseInt(hashString(id), 16), () => arena(id, opts));
}

function arena(id: ArenaId, opts: { player?: PlayerExperienceConfig; visual?: VisualProfile }): EdenProject {
  switch (id) {
    case 'art-playground': {
      const p = baseArena('Art playground', 40, opts.player, opts.visual);
      const m = p.maps[0];
      const wall = { kind: 'category', categoryId: 'cat_wall' } as const;
      paintArea(p, m, [ellipsePolygon(29, 28, 6, 4)], { kind: 'category', categoryId: 'cat_water' }, { paintOver: true });
      paintArea(p, m, [rectPolygon(4, 4, 14, 1.5)], wall, { paintOver: true });
      paintArea(p, m, [rectPolygon(4, 4, 1.5, 10)], wall, { paintOver: true });
      paintArea(p, m, [ellipsePolygon(10, 30, 4, 2.5)], { kind: 'category', categoryId: 'cat_road' }, { paintOver: true });
      placeEntity(p, m, 'player-spawn', { x: 20, y: 22 }, { team: 'blue' });
      placeEntity(p, m, 'monster', { x: 24, y: 16 });
      placeEntity(p, m, 'turret', { x: 12, y: 12 }, { team: 'blue' });
      placeEntity(p, m, 'structure', { x: 31, y: 9 }, { team: 'red' });
      placeEntity(p, m, 'vendor', { x: 14, y: 22 });
      placeEntity(p, m, 'npc', { x: 17, y: 25 });
      placeEntity(p, m, 'treasure-chest', { x: 23, y: 29 });
      for (const [x, y] of [
        [34, 18],
        [36, 22],
        [33, 34],
        [7, 20],
        [6, 35],
      ]) {
        placeEntity(p, m, 'environment-object', { x, y });
      }
      const rock = placeEntity(p, m, 'environment-object', { x: 26, y: 36 });
      rock.overrides = { visual: 'rock' };
      return p;
    }
    case 'navigation': {
      const p = baseArena('Navigation test', 40, opts.player, opts.visual);
      const m = p.maps[0];
      const wall = { kind: 'category', categoryId: 'cat_wall' } as const;
      // a wall across the arena with a 2 m gap, a U-shaped trap and a pond
      paintArea(p, m, [rectPolygon(0, 18, 17, 2)], wall, { paintOver: true });
      paintArea(p, m, [rectPolygon(19, 18, 21, 2)], wall, { paintOver: true });
      paintArea(p, m, [rectPolygon(26, 4, 2, 10), rectPolygon(26, 4, 10, 2), rectPolygon(34, 4, 2, 10)], wall, { paintOver: true });
      paintArea(p, m, [ellipsePolygon(10, 30, 5, 4)], { kind: 'category', categoryId: 'cat_water' }, { paintOver: true });
      placeEntity(p, m, 'player-spawn', { x: 6, y: 6 }, { team: 'blue' });
      placeEntity(p, m, 'structure', { x: 28, y: 30 });
      placeEntity(p, m, 'interaction-point', { x: 31, y: 9 }).overrides = { message: 'You found the way into the U-shaped room.' };
      placeEntity(p, m, 'interaction-point', { x: 20, y: 36 }).overrides = { message: 'You made it through the gap.' };
      return p;
    }
    case 'monsters': {
      const p = baseArena('Monster test', 50, opts.player, opts.visual);
      const m = p.maps[0];
      placeEntity(p, m, 'player-spawn', { x: 8, y: 25 }, { team: 'blue' });
      const mon = placeEntity(p, m, 'monster', { x: 32, y: 25 });
      mon.overrides = { aggroRange: 7, leashRange: 12, respawnTime: 10, spawnCount: 2 };
      placeEntity(p, m, 'boss', { x: 42, y: 10 });
      p.rules.push(createRule({ level: 'project' }, {
        name: 'Announce kills',
        trigger: { type: 'entity.died', params: { subjectType: 'monster' } },
        actions: [{ type: 'message.show', params: { text: 'A monster was defeated!' } }],
      }));
      return p;
    }
    case 'minions': {
      const p = baseArena('Lane test', 80, opts.player, opts.visual);
      const m = p.maps[0];
      const lane = createPath(m, [{ x: 8, y: 40 }, { x: 40, y: 36 }, { x: 72, y: 40 }], { team: 'blue', kind: 'lane', name: 'Lane (blue)' });
      const back = createPath(m, [{ x: 72, y: 40 }, { x: 40, y: 44 }, { x: 8, y: 40 }], { team: 'red', kind: 'lane', name: 'Lane (red)' });
      placeEntity(p, m, 'player-spawn', { x: 10, y: 30 }, { team: 'blue' });
      placeEntity(p, m, 'minion-spawner', { x: 6, y: 40 }, { team: 'blue' }).overrides = { pathId: lane.id, firstWaveTime: 2, waveInterval: 20, minionsPerWave: 3 };
      placeEntity(p, m, 'minion-spawner', { x: 74, y: 40 }, { team: 'red' }).overrides = { pathId: back.id, firstWaveTime: 2, waveInterval: 20, minionsPerWave: 3 };
      placeEntity(p, m, 'turret', { x: 22, y: 36 }, { team: 'blue' });
      placeEntity(p, m, 'turret', { x: 58, y: 44 }, { team: 'red' });
      placeEntity(p, m, 'structure', { x: 3, y: 46 }, { team: 'blue' }).overrides = { destructible: true };
      placeEntity(p, m, 'structure', { x: 77, y: 34 }, { team: 'red' }).overrides = { destructible: true };
      return p;
    }
    case 'team-game': {
      const p = baseArena('Team game test', 60, opts.player, opts.visual);
      const m = p.maps[0];
      p.match = {
        ...p.match, teamSize: 3, startingGold: 500, heroKillGold: 200, heroKillGoldPercent: 15, awayFromBaseSpeedPercent: 2, visionEnabled: true,
        unitVisionRadius: 12, xpPerLevel: 100, maxLevel: 20, respawnAtLevel1: 5, respawnAtMaxLevel: 50,
      };
      const wall = { kind: 'category', categoryId: 'cat_wall' } as const;
      paintArea(p, m, [rectPolygon(24, 10, 3, 12)], wall, { paintOver: true });
      paintArea(p, m, [rectPolygon(33, 38, 3, 12)], wall, { paintOver: true });
      createZone(p, m, [rectPolygon(10, 20, 8, 6)], 'grove', { name: 'Brush west' });
      createZone(p, m, [rectPolygon(42, 34, 8, 6)], 'grove', { name: 'Brush east' });
      placeEntity(p, m, 'player-spawn', { x: 5, y: 55 }, { team: 'blue' });
      placeEntity(p, m, 'player-spawn', { x: 55, y: 5 }, { team: 'red' });
      const blueLane = createPath(m, [{ x: 8, y: 52 }, { x: 30, y: 30 }, { x: 52, y: 8 }], { team: 'blue', kind: 'lane', name: 'Mid (blue)' });
      const redLane = createPath(m, [{ x: 52, y: 8 }, { x: 30, y: 30 }, { x: 8, y: 52 }], { team: 'red', kind: 'lane', name: 'Mid (red)' });
      const minion = { firstWaveTime: 3, waveInterval: 30, minionsPerWave: 3, goldReward: 30, rewardDelivery: 'drop', dropLockTime: 20 };
      placeEntity(p, m, 'minion-spawner', { x: 9, y: 51 }, { team: 'blue' }).overrides = { ...minion, pathId: blueLane.id, dropShareFraction: 50 };
      placeEntity(p, m, 'minion-spawner', { x: 51, y: 9 }, { team: 'red' }).overrides = { ...minion, pathId: redLane.id, dropShareFraction: 50 };
      placeEntity(p, m, 'turret', { x: 14, y: 46 }, { team: 'blue' });
      placeEntity(p, m, 'turret', { x: 46, y: 14 }, { team: 'red' });
      placeEntity(p, m, 'structure', { x: 3, y: 57 }, { team: 'blue' }).overrides = { destructible: true };
      placeEntity(p, m, 'structure', { x: 57, y: 3 }, { team: 'red' }).overrides = { destructible: true };
      placeEntity(p, m, 'monster', { x: 20, y: 34 }).overrides = { goldReward: 40, rewardDelivery: 'drop', initialSpawnTime: 2, respawnTime: 60 };
      const magister = placeEntity(p, m, 'boss', { x: 44, y: 46 });
      magister.name = 'Magister';
      magister.overrides = {
        maxHp: 900, damage: 30, aggression: 'defensive', stationary: true, arenaRadius: 6, arenaDamagePerSecond: 20, arenaSlowPercent: 15,
        regenPercentPerSecond: 20, initialSpawnTime: 5, respawnTime: 90, goldReward: 100, rewardDelivery: 'drop', assistGold: 50,
      };
      const tusk = placeEntity(p, m, 'boss', { x: 16, y: 14 });
      tusk.name = 'Old Tusk';
      tusk.overrides = { maxHp: 900, damage: 30, aggression: 'defensive', stationary: true, arenaRadius: 6, initialSpawnTime: 5, respawnTime: 270, goldReward: 0 };
      for (const [x, y] of [[22, 26], [38, 34]]) placeEntity(p, m, 'capture-point', { x, y }).overrides = { hitsToClaim: 5, visionRadius: 10 };
      const shop = placeEntity(p, m, 'vendor', { x: 7, y: 57 }, { team: 'blue' });
      const potion = { id: 'itm_team_potion', name: 'Potion', rarity: 'common' as const, stats: {}, price: 100 };
      p.items.push(potion);
      shop.overrides = { inventory: [potion.id] };
      const discount = { id: 'buf_tusk', name: 'Old Tusk discount', stat: 'shopPrice' as const, amount: -0.1, mode: 'percent' as const, duration: 0, kind: 'buff' as const, stacking: 'add' as const };
      p.buffs.push(discount);
      p.rules.push(createRule({ level: 'entity', entityId: tusk.id }, {
        name: 'Old Tusk: shop discount for the team',
        trigger: { type: 'entity.died', params: { subjectType: 'boss' } },
        actions: [{ type: 'buff.apply', params: { buffId: discount.id, target: 'killer-team' } }],
      }));
      p.rules.push(createRule({ level: 'project' }, {
        name: 'Victory',
        trigger: { type: 'entity.died', params: { subjectType: 'structure' } },
        actions: [{ type: 'match.end', params: { winner: 'other-team' } }],
      }));
      return p;
    }
  }
}
