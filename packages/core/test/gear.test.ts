import { describe, expect, it } from 'vitest';
import { buildManifest, createArena, ITEM_STATS, Simulation, tierLadder, type ItemDef } from '../src/index.js';

/** Gear shop toolkit: tier ladders, slots, the full-set rule, level requirements, passives and potions. */
const GROWTH = [130, 120, 110, 100, 90, 80, 70, 60, 50];

function shopProject(items: ItemDef[], fullSet = true) {
  const p = createArena('team-game');
  p.match = { ...p.match, teamSize: 1, startingGold: 100000, tierRequiresFullSet: fullSet };
  p.items.push(...items);
  const v = p.maps[0].entities.find((e) => e.typeId === 'vendor')!;
  v.overrides = { ...v.overrides, inventory: p.items.map((i) => i.id) };
  const m = buildManifest(p, p.maps[0].id);
  const sim = new Simulation(m, { seed: 1 });
  const buy = (name: string) => sim.issue({ type: 'buy', vendorId: v.id, itemId: m.items.find((i) => i.name === name)!.id });
  return { sim, m, buy, pl: sim.units.find((u) => u.id === sim.playerId)! };
}

describe('gear shop toolkit', () => {
  it('tier ladder: each tier is the given % stronger than the one before; fixed stats stay', () => {
    const w = tierLadder({ slot: 'weapon', name: 'Weapon', tiers: 10, price: 300, levelPerTier: 2, baseStats: { damage: 10 }, growth: GROWTH });
    expect(w.map((i) => i.stats.damage)).toEqual([10, 23, 50.6, 106.3, 212.5, 403.8, 726.8, 1235.6, 1976.9, 2965.4]);
    expect(w.map((i) => i.requiredLevel)).toEqual([2, 4, 6, 8, 10, 12, 14, 16, 18, 20]);
    const g = tierLadder({ slot: 'greaves', name: 'Greaves', tiers: 10, price: 300, levelPerTier: 2, baseStats: { armor: 1, moveSpeedPercent: 4 }, growth: GROWTH, fixedStats: ['moveSpeedPercent'] });
    expect(g[9].stats.moveSpeedPercent).toBe(4);
    expect(g[9].stats.armor).toBeGreaterThan(290);
    expect(ITEM_STATS.filter((s) => !s.simulated).map((s) => s.key)).toEqual(['mana', 'manaRegen', 'magicDamagePercent', 'cooldownReductionPercent']);
  });

  it('full-set rule, replacing a slot, level requirement and stats on the hero', () => {
    const items = [
      ...tierLadder({ slot: 'weapon', name: 'Weapon', tiers: 2, price: 300, levelPerTier: 0, baseStats: { damage: 10 }, growth: GROWTH }),
      ...tierLadder({ slot: 'chest', name: 'Chest', tiers: 2, price: 300, levelPerTier: 0, baseStats: { armor: 3, maxHp: 60 }, growth: GROWTH }),
      { id: 'itm_crown', name: 'Crown', rarity: 'rare' as const, stats: {}, price: 10, slot: 'crown', requiredLevel: 3 },
    ];
    const { sim, buy, pl } = shopProject(items);
    const baseDamage = pl.damage;
    expect(buy('Weapon T2')).toMatch(/every gear slot at tier 1/);
    expect(buy('Weapon T1')).toBeNull();
    expect(buy('Weapon T2')).toMatch(/still lower: chest/);
    expect(buy('Chest T1')).toBeNull();
    expect(pl.maxHp).toBe(sim.manifest.player.maxHp + 60);
    expect(buy('Weapon T2')).toBeNull();
    expect(pl.equipped).toHaveLength(2);
    expect(sim.itemStat(pl, 'damage')).toBe(23);
    expect(buy('Weapon T1')).toMatch(/already wear a better weapon/);
    expect(buy('Crown')).toBe('Crown needs level 3 (you are level 1).');
    expect(baseDamage).toBe(sim.manifest.player.damage);
    // without the rule, tier 2 can be bought first
    const free = shopProject(items, false);
    expect(free.buy('Weapon T2')).toBeNull();
  });

  it('necklace passives: lifesteal, extra gold, wider vision, low-HP shield; one necklace at a time', () => {
    const neck = (id: string, kind: 'lifesteal' | 'gold-bonus' | 'low-hp-shield' | 'vision-bonus', amount: number): ItemDef => ({ id, name: id, rarity: 'rare', stats: {}, price: 450, slot: 'necklace', passive: { kind, amount, threshold: 30, cooldown: 60 } });
    const { sim, buy, pl } = shopProject([neck('life', 'lifesteal', 10), neck('gold', 'gold-bonus', 10), neck('shield', 'low-hp-shield', 200), neck('eye', 'vision-bonus', 4)]);
    const enemy = sim.units.find((u) => u.kind === 'player' && u.team !== pl.team) ?? sim.units.find((u) => u.kind === 'minion')!;
    expect(buy('life')).toBeNull();
    pl.hp = 100;
    const target = { ...pl, id: 'dummy', kind: 'monster' as const, team: '', hp: 1000, maxHp: 1000, armor: 0, alive: true, shield: 0, equipped: [], damageLog: [], buffs: [] };
    sim.units.push(target);
    sim.applyDamage(target, 100, pl, true);
    expect(pl.hp).toBeCloseTo(110, 6);
    expect(buy('gold')).toBeNull();
    expect(pl.equipped).toEqual([sim.manifest.items.find((i) => i.name === 'gold')!.id]);
    const before = pl.currencies.gold;
    (sim as unknown as { giveCurrency: (u: unknown, c: string, a: number, w: string) => void }).giveCurrency(pl, 'gold', 100, 'test');
    expect(pl.currencies.gold - before).toBe(110);
    expect(buy('shield')).toBeNull();
    pl.hp = pl.maxHp;
    sim.applyDamage(pl, pl.maxHp * 0.75, null, true);
    expect(pl.shield).toBe(200);
    sim.applyDamage(pl, 50, null, true);
    expect(pl.shield).toBe(150);
    void enemy;
  });

  it('potion heals 150 HP over 10 s', () => {
    const { sim, buy, pl } = shopProject([{ id: 'itm_hp', name: 'Healing potion', rarity: 'common', stats: {}, price: 50, consumable: { heal: 150, duration: 10 } }]);
    expect(buy('Healing potion')).toBeNull();
    expect(pl.inventory).toHaveLength(1);
    pl.hp = 100;
    expect(sim.issue({ type: 'use', itemId: 'itm_hp' })).toBeNull();
    expect(pl.inventory).toHaveLength(0);
    sim.run(5);
    expect(pl.hp).toBeGreaterThan(170);
    expect(pl.hp).toBeLessThan(180);
    sim.run(6);
    expect(pl.hp).toBeCloseTo(250, 3);
  });
});

describe('tier ladder options', () => {
  it('one growth number applies to every tier; per-tier additions ignore it', () => {
    const g = tierLadder({ slot: 'greaves', name: 'Greaves', tiers: 10, price: 300, levelPerTier: 2, baseStats: { armor: 10, moveSpeedPercent: 4 }, growth: [35], perTierAdd: { moveSpeedPercent: 2 } });
    expect(g.map((i) => i.stats.moveSpeedPercent)).toEqual([4, 6, 8, 10, 12, 14, 16, 18, 20, 22]);
    expect(g[1].stats.armor).toBe(13.5);
    expect(g[9].stats.armor).toBeCloseTo(10 * 1.35 ** 9, 0);
  });
});
