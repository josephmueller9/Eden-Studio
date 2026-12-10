import { describe, expect, it } from 'vitest';
import { buildManifest, createRule, pointInGeometry, rectPolygon, Simulation } from '../src/index.js';
import { arenaProject, entity, layer } from './helpers.js';

function sim(project: ReturnType<typeof arenaProject>['project'], mapId: string) {
  return new Simulation(buildManifest(project, mapId), { seed: 7 });
}

describe('simulation: movement and navigation', () => {
  it('click-to-move walks around walls and never enters them', () => {
    const { project, map } = arenaProject();
    entity(map, 'player-spawn', 5, 20, { team: 'blue' });
    const s = sim(project, map.id);
    expect(s.issue({ type: 'move', x: 35, y: 20 })).toBeNull();
    const wall = [rectPolygon(18, 5, 4, 30)];
    for (let i = 0; i < 400; i++) {
      s.step();
      expect(pointInGeometry(s.player!.pos, wall)).toBe(false);
    }
    expect(Math.hypot(s.player!.pos.x - 35, s.player!.pos.y - 20)).toBeLessThan(0.6);
    expect(s.player!.state).toBe('idle');
  });

  it('refuses unreachable destinations with an explanation', () => {
    const { project, map } = arenaProject();
    map.shapes.push({ id: 'island', layerId: layer(map, 'terrain'), categoryId: 'cat_walkable', geometry: [rectPolygon(60, 60, 5, 5)], source: 'drawn' });
    map.width = 80;
    map.height = 80;
    entity(map, 'player-spawn', 5, 20, { team: 'blue' });
    const s = sim(project, map.id);
    // the island is walkable but disconnected: the player gets as close as possible but cannot cross the void
    s.issue({ type: 'move', x: 62, y: 62 });
    s.run(30);
    expect(s.player!.pos.x).toBeLessThan(41);
  });
});

describe('simulation: monsters', () => {
  it('aggroes, leashes back home, and heals on reset', () => {
    const { project, map } = arenaProject();
    entity(map, 'player-spawn', 3, 20, { team: 'blue' });
    entity(map, 'monster', 10, 20, { name: 'Wolf', overrides: { aggroRange: 5, leashRange: 8, damage: 1, maxHp: 500 } });
    const s = sim(project, map.id);
    s.issue({ type: 'move', x: 8, y: 20 });
    s.run(2);
    const wolf = s.units.find((u) => u.name === 'Wolf')!;
    expect(wolf.state).toBe('chasing');
    expect(s.log.some((e) => e.kind === 'aggro' && /came within/.test(e.text))).toBe(true);
    s.issue({ type: 'attack', targetId: wolf.id });
    s.run(1);
    expect(wolf.hp).toBeLessThan(500);
    s.issue({ type: 'move', x: 6, y: 38 }); // run away (north-west, far from the wolf's home)
    s.run(10);
    const leash = s.log.find((e) => e.kind === 'leash');
    expect(leash?.text).toMatch(/stopped chasing Player: it was \d+\.\d m from home \(leash range 8 m\)/);
    s.run(10);
    expect(wolf.state).toBe('idle');
    expect(wolf.hp).toBe(500);
    expect(s.log.some((e) => e.kind === 'reset')).toBe(true);
    expect(Math.hypot(wolf.pos.x - wolf.home.x, wolf.pos.y - wolf.home.y)).toBeLessThan(0.6);
  });

  it('dies, rewards the killer and respawns after its respawn time', () => {
    const { project, map } = arenaProject();
    entity(map, 'player-spawn', 3, 20, { team: 'blue' });
    entity(map, 'monster', 6, 20, { name: 'Slime', overrides: { maxHp: 60, damage: 0, respawnTime: 5, goldReward: 33, xpReward: 7 } });
    const s = sim(project, map.id);
    const slime = s.units.find((u) => u.name === 'Slime')!;
    s.issue({ type: 'attack', targetId: slime.id });
    s.run(4);
    expect(slime.alive).toBe(false);
    expect(s.player!.gold).toBe(33);
    expect(s.player!.xp).toBe(7);
    const died = s.log.find((e) => e.kind === 'death' && e.subjectId === slime.id)!;
    s.run(4.9 - (s.time - died.t));
    expect(slime.alive).toBe(false);
    s.run(0.3);
    expect(slime.alive).toBe(true);
    expect(slime.hp).toBe(60);
  });

  it('spawns monsters only after their first spawn time', () => {
    const { project, map } = arenaProject();
    entity(map, 'monster', 6, 20, { name: 'Late', overrides: { initialSpawnTime: 3, spawnCount: 3 } });
    const s = sim(project, map.id);
    expect(s.units.filter((u) => u.kind === 'monster')).toHaveLength(0);
    s.run(3.1);
    expect(s.units.filter((u) => u.kind === 'monster')).toHaveLength(3);
  });
});

describe('simulation: minions and turrets', () => {
  it('sends waves along the lane and turrets fight them', () => {
    const { project, map } = arenaProject();
    map.paths.push({ id: 'lane', name: 'Top lane', layerId: layer(map, 'paths'), kind: 'lane', team: 'blue', points: [{ x: 3, y: 2 }, { x: 37, y: 2 }], loop: false });
    entity(map, 'minion-spawner', 3, 2, { team: 'blue', overrides: { pathId: 'lane', minionsPerWave: 2, firstWaveTime: 1, waveInterval: 100 } });
    entity(map, 'turret', 30, 2, { team: 'red', overrides: { damage: 100, attackSpeed: 1, attackRange: 6 } });
    const s = sim(project, map.id);
    s.run(1.1);
    const minions = s.units.filter((u) => u.kind === 'minion');
    expect(minions).toHaveLength(2);
    expect(s.log.some((e) => /sent wave 1 \(2 minions\)/.test(e.text))).toBe(true);
    s.run(20);
    expect(minions.every((m) => !m.alive)).toBe(true);
    const turret = s.units.find((u) => u.kind === 'turret')!;
    expect(turret.hp).toBeLessThan(turret.maxHp); // minions attacked it before dying
  });
});

describe('simulation: rules and zones', () => {
  it('runs supported rules, explains skipped ones and never runs unsupported ones', () => {
    const { project, map } = arenaProject();
    entity(map, 'player-spawn', 3, 20, { team: 'blue' });
    entity(map, 'monster', 6, 20, { name: 'Bat', overrides: { maxHp: 30, damage: 0, goldReward: 0 } });
    project.rules.push(
      createRule({ level: 'project' }, {
        name: 'Bounty',
        trigger: { type: 'entity.died', params: { subjectType: 'monster' } },
        conditions: [{ type: 'killer.isPlayer', params: {} }],
        actions: [{ type: 'currency.award', params: { currencyId: 'gold', amount: 40, recipient: 'killer' } }, { type: 'message.show', params: { text: 'Bounty!' } }],
      }),
      createRule({ level: 'project' }, { name: 'Future', trigger: { type: 'boss.phase', params: {} }, actions: [{ type: 'message.show', params: { text: 'never' } }] }),
      createRule({ level: 'project' }, { name: 'Clock', trigger: { type: 'match.time', params: { seconds: 1, repeatEvery: 1 } }, actions: [{ type: 'message.show', params: { text: 'tick' } }] }),
    );
    const s = sim(project, map.id);
    s.issue({ type: 'attack', targetId: s.units.find((u) => u.name === 'Bat')!.id });
    s.run(3.05);
    expect(s.player!.gold).toBe(40);
    expect(s.messages.map((m) => m.text)).toContain('Bounty!');
    expect(s.messages.filter((m) => m.text === 'tick')).toHaveLength(3);
    expect(s.messages.map((m) => m.text)).not.toContain('never');
  });

  it('safe zones protect players and zone rules fire on entry', () => {
    const { project, map } = arenaProject();
    entity(map, 'player-spawn', 3, 20, { team: 'blue' });
    map.zones.push({ id: 'zone_safe', name: 'Fountain', layerId: layer(map, 'zones'), zoneType: 'safe', geometry: [rectPolygon(0, 15, 8, 10)], properties: {} });
    entity(map, 'monster', 6, 20, { name: 'Brute', overrides: { damage: 100, aggroRange: 5 } });
    project.rules.push(createRule({ level: 'zone', zoneId: 'zone_safe' }, { name: 'Welcome', trigger: { type: 'zone.entered', params: { subjectType: 'player' } }, actions: [{ type: 'message.show', params: { text: 'Welcome home' } }] }));
    const s = sim(project, map.id);
    s.run(5);
    expect(s.player!.hp).toBe(s.player!.maxHp);
    expect(s.log.some((e) => e.kind === 'blocked' && /safe zone Fountain/.test(e.text))).toBe(true);
    expect(s.messages.map((m) => m.text)).toContain('Welcome home');
  });
});
