/**
 * Items as equipment: the stat catalog, passive effects and a helper that builds a tier ladder
 * (tier 1..N of one slot, each tier a percentage stronger than the one before).
 */
import { createId } from './ids.js';
import type { ItemDef, ItemPassiveKind, PropertyBag } from './schema.js';

export interface ItemStatInfo {
  key: string;
  label: string;
  /** Whether the browser/Unity test simulation uses it yet. */
  simulated: boolean;
  help: string;
}

export const ITEM_STATS: ItemStatInfo[] = [
  { key: 'damage', label: 'Damage', simulated: true, help: 'Added to the hero’s attack damage.' },
  { key: 'armor', label: 'Defense', simulated: true, help: 'Added to armor: damage taken × 100 / (100 + defense).' },
  { key: 'maxHp', label: 'HP', simulated: true, help: 'Added to maximum HP.' },
  { key: 'attackSpeedPercent', label: 'Attack speed %', simulated: true, help: 'Percent faster attacks.' },
  { key: 'moveSpeedPercent', label: 'Move speed %', simulated: true, help: 'Percent faster movement.' },
  { key: 'mana', label: 'Mana', simulated: false, help: 'Stored for your game; the test simulation has no spells or mana yet.' },
  { key: 'manaRegen', label: 'Mana per second', simulated: false, help: 'Stored for your game; the test simulation has no spells or mana yet.' },
  { key: 'magicDamagePercent', label: 'Magic damage %', simulated: false, help: 'Stored for your game; the test simulation has no spells yet.' },
  { key: 'cooldownReductionPercent', label: 'Cooldown reduction %', simulated: false, help: 'Stored for your game; the test simulation has no spells yet.' },
];

export const ITEM_PASSIVES: { kind: ItemPassiveKind; label: string; amountLabel: string; help: string }[] = [
  { kind: 'lifesteal', label: 'Lifesteal', amountLabel: '% of damage healed', help: 'Heals the wearer for a share of the damage they deal.' },
  { kind: 'gold-bonus', label: 'Extra gold', amountLabel: '% extra gold', help: 'Every gold the wearer receives (kills, pick-ups, shares) is increased.' },
  { kind: 'low-hp-shield', label: 'Low-HP shield', amountLabel: 'shield HP', help: 'Below the HP threshold, a shield absorbs damage; then it waits for its cooldown.' },
  { kind: 'vision-bonus', label: 'Wider vision', amountLabel: 'extra metres of vision', help: 'The wearer sees further (fog of war).' },
];

export interface TierLadderOptions {
  slot: string;
  /** Item name; " T1", " T2", ... is appended. */
  name: string;
  tiers: number;
  price: number;
  /** Required level = levelPerTier × tier (0 = no level requirement). */
  levelPerTier: number;
  /** Tier 1 stats. */
  baseStats: Record<string, number>;
  /** Percent each tier is stronger than the one before: growth[0] is tier 2 over tier 1, and so on. */
  growth: number[];
  /** Stats that stay the same at every tier. */
  fixedStats?: string[];
  /** Stats that ignore the % growth and instead go up by this much per tier (for example move speed +2 per tier). */
  perTierAdd?: Record<string, number>;
  rarity?: ItemDef['rarity'];
}

/** Builds tier 1..N of one equipment slot. Values are rounded to 0.1. */
export function tierLadder(o: TierLadderOptions): ItemDef[] {
  const out: ItemDef[] = [];
  let factor = 1;
  for (let t = 1; t <= o.tiers; t++) {
    if (t > 1) factor *= 1 + (o.growth[Math.min(t - 2, o.growth.length - 1)] ?? 0) / 100;
    const stats: PropertyBag = {};
    for (const [k, v] of Object.entries(o.baseStats)) {
      const add = o.perTierAdd?.[k];
      stats[k] = add !== undefined ? Math.round((v + add * (t - 1)) * 10) / 10 : o.fixedStats?.includes(k) ? v : Math.round(v * factor * 10) / 10;
    }
    out.push({
      id: createId('itm'),
      name: `${o.name} T${t}`,
      rarity: o.rarity ?? (t <= 2 ? 'common' : t <= 4 ? 'uncommon' : t <= 6 ? 'rare' : t <= 8 ? 'epic' : 'legendary'),
      stats,
      price: o.price,
      slot: o.slot,
      tier: t,
      requiredLevel: o.levelPerTier > 0 ? o.levelPerTier * t : undefined,
    });
  }
  return out;
}
