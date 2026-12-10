// Shared scenario definitions for the Unity bridge parity check.
// The same scripted commands run in the TypeScript simulation (the reference) and in the C# port
// that ships in the Unity package; tools/unity-check/SimTests.cs replays them and compares.

/**
 * Ops:
 *   { move: [x, y] }                    issue a move command
 *   { attack: 'monster' }               attack the nearest living unit of that kind
 *   { interact: '<entity typeId>' }     interact with the nearest entity of that type
 *   { run: seconds }                    step the simulation (dt 0.05)
 *   { steps: n }                        step n times
 *   { buy: '<item name>' }              buy from the nearest vendor
 *   { use: '<item name>' }              use an item from the bag
 *   { snap: true }                      record a snapshot (units + log length)
 */
import { readFileSync } from 'node:fs';

export function scenarios(core) {
  const { createArena, RULE_RECIPES, createRule } = core;
  const list = [];

  for (const a of core.ARENAS) {
    list.push({ name: `${a.id}-idle`, project: createArena(a.id), seed: 1, ops: [{ run: 5 }, { snap: true }] });
  }

  // A whole team match with bots on every hero (gold drops, kill credit, bosses, lanterns, fog of war).
  list.push({ name: 'team-game-autoplay', project: createArena('team-game'), seed: 5, autoplay: true, ops: [...repeat(8, [{ run: 15 }, { snap: true }])] });

  // Gear shop: slots, tiers, the full-set rule, level requirement, necklace passives, a potion; then a fight.
  const shop = createArena('team-game');
  shop.match = { ...shop.match, teamSize: 1, startingGold: 20000, tierRequiresFullSet: true };
  const ladder = (slot, name, baseStats) => core.tierLadder({ slot, name, tiers: 3, price: 300, levelPerTier: 0, baseStats, growth: [130, 120], fixedStats: ['moveSpeedPercent'] });
  shop.items.push(
    ...ladder('weapon', 'Weapon', { damage: 10 }),
    ...ladder('chest', 'Chest', { armor: 3, maxHp: 60 }),
    ...ladder('greaves', 'Greaves', { armor: 1, moveSpeedPercent: 4 }),
    { id: 'itm_lvl', name: 'Crown', rarity: 'epic', stats: { armor: 1 }, price: 100, slot: 'crown', requiredLevel: 2 },
    { id: 'itm_neck_life', name: 'Lifesteal necklace', rarity: 'rare', stats: { damage: 2 }, price: 450, slot: 'necklace', passive: { kind: 'lifesteal', amount: 10 } },
    { id: 'itm_neck_shield', name: 'Shield necklace', rarity: 'rare', stats: { maxHp: 30 }, price: 450, slot: 'necklace', passive: { kind: 'low-hp-shield', amount: 200, threshold: 30, cooldown: 60 } },
    { id: 'itm_potion', name: 'Healing potion', rarity: 'common', stats: {}, price: 50, consumable: { heal: 150, duration: 10 } },
  );
  const vendor = shop.maps[0].entities.find((e) => e.typeId === 'vendor');
  vendor.overrides = { ...vendor.overrides, inventory: shop.items.map((i) => i.id) };
  list.push({
    name: 'gear-shop',
    project: shop,
    seed: 6,
    ops: [
      { buy: 'Weapon T2' }, { buy: 'Weapon T1' }, { buy: 'Chest T1' }, { buy: 'Weapon T2' }, { buy: 'Greaves T1' }, { buy: 'Weapon T2' },
      { buy: 'Weapon T1' }, { buy: 'Crown' }, { buy: 'Lifesteal necklace' }, { buy: 'Healing potion' }, { buy: 'Healing potion' }, { snap: true }, { run: 4 },
      { attack: 'minion' }, { run: 20 }, { snap: true },
      { move: [6, 54] }, { run: 6 }, { buy: 'Shield necklace' }, { move: [44, 16] }, { run: 14 }, { snap: true }, { move: [6, 54] },
      { use: 'Healing potion' }, { use: 'Weapon T2' }, { run: 4 }, { snap: true }, { run: 8 }, { snap: true },
    ],
  });

  // The same shop limited by a character loadout (RPG-owned tiers) and a starting necklace.
  const locked = structuredClone(shop);
  locked.match = { ...locked.match, shopGearLimit: 'loadout', loadout: { tiers: { weapon: 1, chest: 2, greaves: 2 }, startingItemId: 'itm_neck_shield' } };
  list.push({
    name: 'gear-loadout',
    project: locked,
    seed: 7,
    ops: [{ buy: 'Weapon T1' }, { buy: 'Chest T1' }, { buy: 'Greaves T1' }, { buy: 'Weapon T2' }, { buy: 'Chest T2' }, { buy: 'Greaves T2' }, { buy: 'Lifesteal necklace' }, { run: 2 }, { snap: true },
      // games with several hero types: their own base HP (items still add on top); purchases for any hero
      { baseMaxHp: 900 }, { snap: true }, { buyFor: 'Weapon T2' }, { buyFor: 'Helm T1' }, { run: 1 }, { snap: true }],
  });

  list.push({
    name: 'navigation-gap',
    project: createArena('navigation'),
    seed: 1,
    ops: [{ move: [6, 34] }, ...repeat(8, [{ steps: 50 }, { snap: true }]), { interact: 'interaction-point' }, { run: 6 }, { snap: true }],
    checks: { playerNear: [6, 34, 1], wallBand: true },
  });

  list.push({
    name: 'minions-lane',
    project: createArena('minions'),
    seed: 2,
    ops: [...repeat(6, [{ run: 5 }, { snap: true }])],
    checks: { minMinions: [8, 6] },
  });

  // Monster camp with the world rules exercised: bounty, loot, buff, a timed announcement and match time.
  const p = createArena('monsters');
  p.items.push({ id: 'item_potion', name: 'Potion', rarity: 'common', stats: {}, price: 10 });
  p.lootTables.push({
    id: 'loot_wolf',
    name: 'Wolf loot',
    ownership: 'killer',
    entries: [
      { id: 'le1', kind: 'item', refId: 'item_potion', chance: 0.6, min: 1, max: 1 },
      { id: 'le2', kind: 'currency', refId: 'gold', chance: 1, min: 5, max: 15 },
    ],
  });
  p.buffs.push({ id: 'buff_haste', name: 'Haste', stat: 'moveSpeed', amount: 0.25, mode: 'percent', duration: 6, kind: 'buff' });
  const scope = { level: 'project' };
  p.rules.push(RULE_RECIPES.find((r) => r.id === 'monster-bounty').build(scope));
  p.rules.push(createRule(scope, {
    name: 'Wolf loot',
    trigger: { type: 'entity.died', params: { subjectType: 'monster' } },
    conditions: [{ type: 'killer.isPlayer', params: {} }, { type: 'random.chance', params: { percent: 70 } }],
    actions: [{ type: 'loot.roll', params: { lootTableId: 'loot_wolf', recipient: 'killer' } }],
  }));
  p.rules.push(createRule(scope, {
    name: 'Haste on kill',
    trigger: { type: 'entity.died', params: { subjectType: 'monster' } },
    actions: [{ type: 'buff.apply', params: { buffId: 'buff_haste', target: 'killer' } }],
  }));
  p.rules.push(createRule(scope, {
    name: 'Ten seconds',
    trigger: { type: 'match.time', params: { seconds: 10, repeatEvery: 0 } },
    actions: [{ type: 'message.show', params: { text: 'Ten seconds have passed.' } }],
  }));
  // fixed rule ids keep the committed test data stable between runs
  p.rules.forEach((r, i) => (r.id = `rul_scenario${String(i + 1).padStart(2, '0')}`));
  list.push({
    name: 'monsters-rules',
    project: p,
    seed: 3,
    ops: [
      { move: [27, 25] },
      { run: 3 },
      { snap: true },
      { attack: 'monster' },
      ...repeat(6, [{ run: 4 }, { snap: true }]),
      { attack: 'monster' },
      ...repeat(4, [{ run: 4 }, { snap: true }]),
      { move: [6, 44] },
      ...repeat(4, [{ run: 4 }, { snap: true }]),
    ],
    checks: { monsterDied: true },
  });

  // The full example project (imported test map, 12 turrets, lanes, camps, rules): a large grid,
  // lane minions fighting turrets, and the player crossing the map and coming back.
  const example = core.importPortable(readFileSync(new URL('../../examples/projects/moba-example.eden.json', import.meta.url), 'utf8')).project;
  list.push({
    name: 'moba-example',
    project: example,
    seed: 4,
    ops: [{ move: [60, 60] }, ...repeat(8, [{ run: 4 }, { snap: true }]), { attack: 'minion' }, ...repeat(4, [{ run: 4 }, { snap: true }]), { move: [20, 100] }, ...repeat(4, [{ run: 4 }, { snap: true }])],
    checks: { minMinions: [6, 2] },
  });
  return list;
}

function repeat(n, ops) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(...ops);
  return out;
}

const r3 = (v) => Math.round(v * 1000) / 1000;

export function snapshot(sim) {
  return {
    t: r3(sim.time),
    log: sim.log.length,
    ended: sim.ended ? sim.ended.winner : '',
    units: sim.units.map((u) => ({
      id: u.id,
      kind: u.kind,
      team: u.team,
      name: u.name,
      alive: u.alive,
      state: u.state,
      x: r3(u.pos.x),
      y: r3(u.pos.y),
      hp: r3(u.hp),
      gold: r3(u.currencies?.gold ?? u.gold ?? 0),
      xp: r3(u.xp),
      items: u.inventory.length,
      maxHp: r3(u.maxHp),
      equipped: (u.equipped ?? []).join(','),
      shield: r3(u.shield ?? 0),
    })),
  };
}

function nearest(sim, list) {
  const pl = sim.player;
  let best = null;
  let bd = Infinity;
  for (const c of list) {
    const d = Math.hypot(c.x - pl.pos.x, c.y - pl.pos.y);
    if (d < bd - 1e-9) {
      bd = d;
      best = c;
    }
  }
  return best;
}

/** Runs the ops on the TypeScript simulation and returns the expected trace. */
export function runReference(core, manifest, sc) {
  const sim = new core.Simulation(manifest, { seed: sc.seed, autoplay: !!sc.autoplay });
  const snaps = [];
  const results = [];
  for (const op of sc.ops) {
    if (op.move) results.push(sim.issue({ type: 'move', x: op.move[0], y: op.move[1] }));
    else if (op.attack) {
      const t = nearest(sim, sim.units.filter((u) => u.alive && u.kind === op.attack).map((u) => ({ id: u.id, x: u.pos.x, y: u.pos.y })));
      results.push(t ? sim.issue({ type: 'attack', targetId: t.id }) : 'no target');
    } else if (op.interact) {
      const t = nearest(sim, manifest.entities.filter((e) => e.typeId === op.interact).map((e) => ({ id: e.id, x: e.position.x, y: manifest.mapHeight - e.position.z })));
      results.push(t ? sim.issue({ type: 'interact', entityId: t.id }) : 'no target');
    } else if (op.buy) {
      const v = nearest(sim, manifest.entities.filter((e) => e.typeId === 'vendor').map((e) => ({ id: e.id, x: e.position.x, y: manifest.mapHeight - e.position.z })));
      const item = manifest.items.find((i) => i.name === op.buy);
      results.push(v && item ? sim.issue({ type: 'buy', vendorId: v.id, itemId: item.id }) : 'no target');
    } else if (op.baseMaxHp) sim.setBaseMaxHp(sim.player, op.baseMaxHp);
    else if (op.buyFor) {
      const v = nearest(sim, manifest.entities.filter((e) => e.typeId === 'vendor').map((e) => ({ id: e.id, x: e.position.x, y: manifest.mapHeight - e.position.z })));
      const item = manifest.items.find((i) => i.name === op.buyFor);
      results.push(v && item ? sim.buyFor(sim.player, v.id, item.id) : 'no target');
    } else if (op.use) {
      const item = manifest.items.find((i) => i.name === op.use);
      results.push(item ? sim.issue({ type: 'use', itemId: item.id }) : 'no target');
    } else if (op.run) sim.run(op.run);
    else if (op.steps) for (let i = 0; i < op.steps; i++) sim.step();
    else if (op.snap) snaps.push(snapshot(sim));
  }
  return {
    snapshots: snaps,
    results: results.map((r) => r ?? ''),
    log: sim.log.map((e) => ({ t: r3(e.t), kind: e.kind, text: e.text, subjectId: e.subjectId ?? '', otherId: e.otherId ?? '', ruleId: e.ruleId ?? '' })),
    messages: sim.messages.map((m) => m.text),
  };
}
