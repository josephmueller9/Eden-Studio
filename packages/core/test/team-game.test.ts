import { describe, expect, it } from 'vitest';
import { buildManifest, createArena, Simulation, validateProject, type SimUnit } from '../src/index.js';

/**
 * Team-game toolkit, each piece on its own in the 'team-game' arena: heroes and bots, fog of war with brush,
 * capture points, dropped gold (owner lock, sharing, helper gold), a boss arena, a team-wide shop discount,
 * hero kill credit, the away-from-base speed bonus and level-based respawn.
 */
const project = createArena('team-game');
const manifest = buildManifest(project, project.maps[0].id);
const make = (opts: { autoplay?: boolean; seed?: number } = {}) => new Simulation(manifest, { seed: opts.seed ?? 1, autoplay: opts.autoplay });
const named = (sim: Simulation, name: string) => sim.units.find((u) => u.name === name)!;
const heroes = (sim: Simulation, team: string) => sim.heroes.filter((h) => h.team === team);
const place = (u: SimUnit, x: number, y: number) => {
  u.pos = { x, y };
  u.path = [];
  u.state = 'idle';
  u.targetId = null;
};
/** Park every bot far away and idle so a test controls who is where. */
const freeze = (sim: Simulation) => {
  for (const h of sim.heroes) if (h.bot) {
    h.alive = false;
    h.state = 'dead';
    h.bot = false; // stays where the test puts it once revived
  }
};

describe('team game toolkit', () => {
  it('builds without errors and starts with 3 heroes per team, all with starting gold', () => {
    expect(validateProject(project).filter((i) => i.severity === 'error')).toEqual([]);
    expect(manifest.match.teamSize).toBe(3);
    const sim = make();
    expect(heroes(sim, 'blue')).toHaveLength(3);
    expect(heroes(sim, 'red')).toHaveLength(3);
    expect(sim.heroes.filter((h) => h.bot)).toHaveLength(5);
    expect(sim.heroes.every((h) => h.currencies.gold === 500)).toBe(true);
  });

  it('fog of war: enemies are hidden far away, behind walls and inside brush', () => {
    const sim = make();
    freeze(sim);
    const me = sim.player!;
    const enemy = heroes(sim, 'red')[0];
    enemy.alive = true;
    sim.step();
    expect(sim.canSee('blue', enemy)).toBe(false); // across the map
    place(me, 30, 20);
    place(enemy, 36, 20);
    sim.run(0.3);
    expect(sim.canSee('blue', enemy)).toBe(true); // 6 m away in the open
    place(enemy, 20, 16); // the wall at x 24-27 is between them
    sim.run(0.3);
    expect(sim.canSee('blue', enemy)).toBe(false);
    place(me, 8, 23);
    place(enemy, 14, 23); // inside the west brush
    sim.run(0.3);
    expect(sim.canSee('blue', enemy)).toBe(false);
    expect(sim.issue({ type: 'attack', targetId: enemy.id })).toMatch(/hidden/);
    place(me, 11, 23); // step into the same brush: now visible
    sim.run(0.3);
    expect(sim.canSee('blue', enemy)).toBe(true);
  });

  it('lanterns: 5 hits claim one whatever the damage, it refills, and the other team can take it back', () => {
    const sim = make();
    freeze(sim);
    const lantern = sim.units.find((u) => u.kind === 'capture')!;
    expect(lantern.team).toBe('');
    const me = sim.player!;
    me.damage = 999;
    place(me, lantern.pos.x - 1.5, lantern.pos.y);
    expect(sim.issue({ type: 'attack', targetId: lantern.id })).toBeNull();
    for (let i = 0; i < 4; i++) sim.applyDamage(lantern, 999, me, false);
    expect(lantern.team).toBe('');
    expect(lantern.hp).toBe(1);
    sim.applyDamage(lantern, 999, me, false);
    expect(lantern.team).toBe('blue');
    expect(lantern.hp).toBe(5);
    expect(sim.issue({ type: 'attack', targetId: lantern.id })).toMatch(/your team/);
    const red = heroes(sim, 'red')[0];
    red.alive = true;
    for (let i = 0; i < 5; i++) sim.applyDamage(lantern, 1, red, false);
    expect(lantern.team).toBe('red');
    // the owning team sees around it
    place(red, 50, 50);
    place(me, lantern.pos.x + 3, lantern.pos.y);
    sim.run(0.3);
    expect(sim.canSee('red', me)).toBe(true);
  });

  it('minion gold drops for the opposing team, locked for 20 s, and is shared with a nearby ally', () => {
    const sim = make();
    sim.run(3.1); // first wave
    freeze(sim);
    const minion = sim.units.find((u) => u.kind === 'minion' && u.team === 'red' && u.alive)!;
    place(minion, 40, 40);
    const turret = sim.units.find((u) => u.kind === 'turret' && u.team === 'blue')!;
    sim.applyDamage(minion, 99999, turret, true); // killed by a turret: still drops
    const drop = sim.drops[sim.drops.length - 1];
    expect(drop).toMatchObject({ amount: 30, ownerTeam: 'blue' });
    const red = heroes(sim, 'red')[0];
    red.alive = true;
    place(red, 40, 40);
    sim.step();
    expect(sim.drops).toContain(drop); // red may not take it yet
    expect(sim.canPickUp(drop, red)).toBe(false);
    sim.run(19.8);
    expect(sim.drops).toContain(drop);
    sim.run(0.3);
    expect(sim.drops).not.toContain(drop); // after 20 s anyone may
    expect(sim.log.some((e) => e.kind === 'pickup' && e.subjectId === red.id && e.text.includes('30 gold'))).toBe(true);

    // a blue hero takes the next one at once; the nearest blue ally gets 50 % on top
    const m2 = sim.units.find((u) => u.kind === 'minion' && u.team === 'red' && u.alive)!;
    place(m2, 30, 45);
    const me = sim.player!;
    const ally = heroes(sim, 'blue')[1];
    ally.alive = true;
    place(me, 30, 45);
    place(ally, 33, 45);
    const before = [me.currencies.gold, ally.currencies.gold];
    sim.applyDamage(m2, 99999, turret, true);
    sim.step();
    expect(me.currencies.gold).toBe(before[0]! + 30);
    expect(ally.currencies.gold).toBe(before[1]! + 15);
  });

  it('Magister: holds its arena, hurts and slows heroes in it, gives up and heals 20 %/s when they leave', () => {
    const sim = make();
    freeze(sim);
    sim.run(5.1);
    const mag = named(sim, 'Magister');
    expect(mag.alive).toBe(true);
    const me = sim.player!;
    place(me, mag.pos.x - 3, mag.pos.y);
    sim.applyDamage(mag, 450, me, true);
    expect(mag.state).toBe('chasing');
    const hp = me.hp;
    sim.run(1);
    expect(me.hp).toBeLessThan(hp - 15); // arena damage 20/s
    expect(me.buffs.some((b) => b.stat === 'moveSpeed' && b.amount === -0.15)).toBe(true);
    expect(mag.pos).toEqual(mag.home); // never moves
    place(me, 10, 50); // leave the arena
    sim.run(0.1);
    expect(mag.state).toBe('idle');
    const low = mag.hp;
    sim.run(1);
    expect(mag.hp).toBeGreaterThan(low + 0.15 * mag.maxHp); // about 20 % per second, gradually
    expect(mag.hp).toBeLessThan(mag.maxHp);
    sim.run(5);
    expect(mag.hp).toBe(mag.maxHp);
  });

  it('Magister kill: 100 gold dropped for the killing team; picking it up pays 50 to every helper, wherever they are', () => {
    const sim = make();
    freeze(sim);
    sim.run(5.1);
    const mag = named(sim, 'Magister');
    const [me, a, b] = heroes(sim, 'blue');
    for (const h of [a, b]) h.alive = true;
    place(me, mag.pos.x - 2, mag.pos.y);
    place(a, mag.pos.x + 2, mag.pos.y);
    place(b, 20, 50);
    sim.applyDamage(mag, 300, a, true);
    sim.applyDamage(mag, 300, b, true); // b helped earlier and walked away
    a.alive = false; // and a died before the kill
    sim.applyDamage(mag, 9999, me, true);
    expect(sim.drops[0]).toMatchObject({ amount: 100, ownerTeam: 'blue' });
    const gold = [me, a, b].map((h) => h.currencies.gold!);
    sim.step();
    expect(me.currencies.gold).toBe(gold[0] + 100);
    expect(a.currencies.gold).toBe(gold[1] + 50);
    expect(b.currencies.gold).toBe(gold[2] + 50);
  });

  it('Old Tusk: the killing team gets a shop discount for the rest of the match; two kills add up to 20 %', () => {
    const sim = make();
    freeze(sim);
    sim.run(5.1);
    const tusk = named(sim, 'Old Tusk');
    const me = sim.player!;
    const shop = manifest.entities.find((e) => e.typeId === 'vendor')!;
    const potion = manifest.items[0].id;
    place(me, 7, 56);
    sim.applyDamage(tusk, 99999, me, true);
    expect(me.currencies.gold).toBe(500); // no gold for Old Tusk
    expect(sim.issue({ type: 'buy', vendorId: shop.id, itemId: potion })).toBeNull();
    expect(me.currencies.gold).toBe(410);
    sim.run(271); // respawns after 270 s; the discount is still there
    sim.applyDamage(named(sim, 'Old Tusk'), 99999, me, true);
    place(me, 7, 56);
    expect(sim.issue({ type: 'buy', vendorId: shop.id, itemId: potion })).toBeNull();
    expect(me.currencies.gold).toBe(330);
    expect(heroes(sim, 'blue').every((h) => sim.teamBuffs.get('blue')!.length === 2 && h)).toBeTruthy();
  });

  it('kill credit: a hero finished by a turret counts for the last enemy hero who hit them', () => {
    const sim = make();
    freeze(sim);
    const me = sim.player!;
    const red = heroes(sim, 'red')[0];
    red.alive = true;
    red.currencies.gold = 1000;
    place(red, 30, 30);
    sim.applyDamage(red, 10, me, false);
    sim.run(3);
    const turret = sim.units.find((u) => u.kind === 'turret' && u.team === 'blue')!;
    const before = me.currencies.gold!;
    sim.applyDamage(red, 99999, turret, true);
    expect(me.currencies.gold).toBe(before + 200 + 150);
    // after the window (10 s) there is no credit
    const red2 = heroes(sim, 'red')[1];
    red2.alive = true;
    red2.state = 'idle';
    sim.applyDamage(red2, 10, me, false);
    sim.run(11);
    const g = me.currencies.gold!;
    sim.applyDamage(red2, 99999, turret, true);
    expect(me.currencies.gold).toBe(g);
  });

  it('heroes are 2 % faster walking away from their base, and respawn slower at higher levels', () => {
    const sim = make();
    freeze(sim);
    const me = sim.player!;
    place(me, 20, 40);
    sim.issue({ type: 'move', x: 30, y: 30 }); // toward the middle
    sim.run(1);
    const forward = Math.hypot(me.pos.x - 20, me.pos.y - 40);
    place(me, 30, 30);
    sim.issue({ type: 'move', x: 20, y: 40 }); // back home
    sim.run(1);
    const back = Math.hypot(me.pos.x - 30, me.pos.y - 30);
    expect(forward / back).toBeCloseTo(1.02, 2);

    const red = heroes(sim, 'red')[0];
    red.alive = true;
    sim.applyDamage(me, 99999, red, true);
    sim.run(4.9);
    expect(me.alive).toBe(false);
    sim.run(0.2);
    expect(me.alive).toBe(true); // level 1: 5 s
    me.xp = 1900; // level 20
    expect(sim.level(me)).toBe(20);
    sim.applyDamage(me, 99999, red, true);
    sim.run(49.9);
    expect(me.alive).toBe(false);
    sim.run(0.2);
    expect(me.alive).toBe(true);
  });

  it('a whole match with every hero played by bots runs, is deterministic, and moves gold around', () => {
    const run = () => {
      const sim = make({ autoplay: true, seed: 3 });
      sim.run(240);
      return sim;
    };
    const a = run();
    const b = run();
    expect(a.log.length).toBe(b.log.length);
    expect(a.heroes.map((h) => h.currencies.gold)).toEqual(b.heroes.map((h) => h.currencies.gold));
    expect(a.log.some((e) => e.kind === 'pickup')).toBe(true);
    expect(a.log.some((e) => e.kind === 'drop')).toBe(true);
    expect(a.heroes.some((h) => (h.currencies.gold ?? 0) > 500)).toBe(true);
  });
});
