import { getItem, getPotion, getSpell, kits, styles, tuning } from './content';
import type { BoonDef, ItemDef, PotionDef, SpellDef, StatId, Stats, StyleId } from './types';

export interface Kit { weapon: string; armour: string; ring: string; potions: string[] }
export interface Loadout {
  weapon: ItemDef; armour: ItemDef; ring: ItemDef;
  /** Added to every hit the wizard and summons deal: 0.2 is +20%. */
  damageBonus: number;
  spells: SpellDef[]; potions: PotionDef[]; stats: Stats;
  style: StyleId; stylePoints: Record<StyleId, number>;
}

/** The starter kit, with its weapon swapped for the one being compared. */
export const kitWith = (weapon: string): Kit =>
  ({ weapon, armour: kits.armour, ring: kits.ring, potions: [...kits.potions] });

export function scoreStyle(weapon: ItemDef, armour: ItemDef, ring: ItemDef) {
  const points: Record<StyleId, number> = { aggressive: 0, cautious: 0, commander: 0, guardian: 0 };
  const per = tuning.stylePoints;
  if (weapon.style) points[weapon.style] += per.spell * (weapon.spells?.length ?? 0);
  if (armour.style) points[armour.style] += per.armour;
  if (ring.style) points[ring.style] += per.ring;
  const best = Math.max(...Object.values(points));
  const tied = (Object.keys(points) as StyleId[]).filter((id) => points[id] === best);
  const style = weapon.style && tied.includes(weapon.style) ? weapon.style : tied[0];
  return { style, points };
}

export function buildLoadout(kit: Kit, boons: BoonDef[] = []): Loadout {
  const [weapon, armour, ring] = [kit.weapon, kit.armour, kit.ring].map(getItem);
  const stats: Stats = { ...tuning.wizard.stats };
  for (const item of [weapon, armour, ring]) {
    // Items are worn at their lowest rarity. Random bonuses arrive with drops in milestone 3.
    const multiplier = tuning.rarityMultiplier[item.from];
    for (const [stat, value] of Object.entries(item.stats)) {
      // The tiny nudge keeps halves such as 11.5 rounding up despite binary fractions.
      stats[stat as StatId] += Math.round(value * multiplier + 1e-9);
    }
  }
  for (const boon of boons) {
    for (const [stat, value] of Object.entries(boon.stats)) stats[stat as StatId] += value;
  }
  stats.maxHp = Math.max(1, Math.round(stats.maxHp * boons.reduce((m, b) => m * (1 + b.maxHpShare), 1)));
  stats.haste = Math.min(stats.haste, tuning.wizard.hasteCap);
  stats.critChance = Math.min(stats.critChance, tuning.wizard.critCap);
  const { style, points } = scoreStyle(weapon, armour, ring);
  if (!styles[style].behaviour) {
    throw new Error(`The ${styles[style].name} style has no behaviour yet (due with Runeplate, milestone 3)`);
  }
  return {
    damageBonus: boons.reduce((sum, b) => sum + b.damage, 0),
    weapon, armour, ring, stats, style, stylePoints: points,
    spells: (weapon.spells ?? []).map(getSpell), potions: kit.potions.map(getPotion),
  };
}
