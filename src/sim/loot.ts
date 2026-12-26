import { bonusRules, effects, items, lootRules, potions, RARITIES, type LootSource } from './content';
import { freshPotion } from './loadout';
import type { Rng } from './rng';
import type { Gear, PotionStack, Rarity, Slot, StatId } from './types';

const SLOTS: Slot[] = ['weapon', 'armour', 'ring'];

export function rollRarity(rng: Rng, odds: number[], bump: number): Rarity {
  let roll = rng.next() * odds.reduce((a, b) => a + b, 0);
  let tier = odds.findIndex((share) => (roll -= share) < 0);
  if (tier < 0) tier = 0;
  if (rng.chance(bump)) tier++;
  return RARITIES[Math.min(tier, RARITIES.length - 1)];
}

/** Takes `count` different entries. */
function pickSome<T>(rng: Rng, from: T[], count: number): T[] {
  const pool = [...from];
  return Array.from({ length: Math.min(count, pool.length) }, () => pool.splice(Math.floor(rng.next() * pool.length), 1)[0]);
}

const atOrBelow = (from: Rarity, rarity: Rarity) => RARITIES.indexOf(from) <= RARITIES.indexOf(rarity);

/** Rarity first, then an item allowed at that rarity, then its bonuses and unique effects. */
export function makeGear(rng: Rng, slot: Slot, rarity: Rarity): Gear {
  const item = rng.pick(items.filter((i) => i.slot === slot && !i.starter && atOrBelow(i.from, rarity)));
  const stats = pickSome(rng, Object.keys(bonusRules.rolls) as StatId[], bonusRules.count[rarity]);
  return {
    uid: 0, item: item.id, rarity,
    bonuses: stats.map((stat) => {
      const [least, most] = bonusRules.rolls[stat];
      return { stat, value: least + Math.floor(rng.next() * (most - least + 1)) };
    }),
    effects: pickSome(rng, effects.filter((e) => e.slot === slot), bonusRules.effects[rarity] ?? 0).map((e) => e.id),
  };
}

export function makePotion(rng: Rng, rarity: Rarity): PotionStack {
  return freshPotion(rng.pick(potions.filter((p) => p.rarity === rarity)).id);
}

/** What one cleared room drops, if anything. */
export function rollDrops(rng: Rng, source: LootSource, bump: number, extraChance = 0): { gear: Gear[]; potions: PotionStack[] } {
  const odds = lootRules.rarityOdds[source];
  // Every roll is made in the same order, so one result never shifts another.
  const gear = rng.chance(lootRules.gearChance[source] * (1 + extraChance)) ? [makeGear(rng, rng.pick(SLOTS), rollRarity(rng, odds, bump))] : [];
  const drinks = rng.chance(lootRules.potionChance[source]) ? [makePotion(rng, rollRarity(rng, odds, bump))] : [];
  return { gear, potions: drinks };
}
