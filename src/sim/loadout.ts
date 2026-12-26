import { getEffect, getItem, getNode, getPotion, getSpell, kits, sets, styles, tuning } from './content';
import type { BoonDef, Gear, ItemDef, Kit, Perk, PotionDef, PotionStack, SetDef, SpellDef, StatId, Stats, StyleId } from './types';
export type { Kit } from './types';

export interface ActiveSet { tag: string; count: number; set: SetDef }
export interface Loadout {
  weapon: ItemDef; armour: ItemDef; ring: ItemDef;
  spells: SpellDef[]; potions: PotionDef[]; stats: Stats;
  style: StyleId; stylePoints: Record<StyleId, number>;
  perks: Perk[]; sets: ActiveSet[];
}

/** A plain copy of an item: no random bonuses or unique effects. */
export const plainGear = (item: string, rarity = getItem(item).from): Gear => ({ uid: 0, item, rarity, bonuses: [], effects: [] });
export const freshPotion = (potion: string, uid = 0): PotionStack => ({ uid, potion, charges: getPotion(potion).charges });
/** The free starter kit, optionally with another weapon for comparison. */
export const kitWith = (weapon = kits.weapons[0]): Kit => ({
  weapon: plainGear(weapon), armour: plainGear(kits.armour), ring: plainGear(kits.ring), potions: kits.potions.map((p) => freshPotion(p)),
});

export function scoreStyle(weapon: ItemDef, armour: ItemDef, ring: ItemDef, learned?: SpellDef | null) {
  const points: Record<StyleId, number> = { aggressive: 0, cautious: 0, commander: 0, guardian: 0 };
  const per = tuning.stylePoints;
  if (weapon.style) points[weapon.style] += per.spell * (weapon.spells?.length ?? 0);
  if (learned?.style) points[learned.style] += per.spell;
  if (armour.style) points[armour.style] += per.armour;
  if (ring.style) points[ring.style] += per.ring;
  const best = Math.max(...Object.values(points));
  const tied = (Object.keys(points) as StyleId[]).filter((id) => points[id] === best);
  const style = weapon.style && tied.includes(weapon.style) ? weapon.style : tied[0];
  return { style, points };
}

/** Base stats at a rarity, rounded to whole numbers with halves up. */
export const itemStat = (value: number, gear: Gear) => Math.round(value * tuning.rarityMultiplier[gear.rarity] + 1e-9);

export function countTags(items: ItemDef[]): ActiveSet[] {
  return Object.keys(sets).map((tag) => ({ tag, set: sets[tag], count: items.filter((i) => i.tags.includes(tag)).length })).filter((s) => s.count > 0);
}

export function buildLoadout(kit: Kit, boons: BoonDef[] = []): Loadout {
  const worn = [kit.weapon, kit.armour, kit.ring];
  const [weapon, armour, ring] = worn.map((g) => getItem(g.item));
  const learned = kit.learned ? getSpell(kit.learned) : null;
  const stats: Stats = { ...tuning.wizard.stats };
  const active = countTags([weapon, armour, ring]);
  const perks: Perk[] = [
    ...weapon.perks, ...armour.perks, ...ring.perks,
    ...worn.flatMap((g) => g.effects.flatMap((e) => getEffect(e).perks)),
    ...active.flatMap(({ set, count }) => [...(count >= 2 ? set.two.perks : []), ...(count >= 3 ? set.three.perks : [])]),
  ];
  for (const id of kit.skills ?? []) perks.push(...getNode(id).perks);
  for (const boon of boons) if (boon.damage) perks.push({ type: 'damage', value: boon.damage });

  for (const gear of worn) {
    for (const [stat, value] of Object.entries(getItem(gear.item).stats)) stats[stat as StatId] += itemStat(value, gear);
    for (const { stat, value } of gear.bonuses) stats[stat] += value;
  }
  for (const p of perks) if (p.type === 'stat') stats[p.stat!] += p.value;
  for (const boon of boons) for (const [stat, value] of Object.entries(boon.stats)) stats[stat as StatId] += value;

  const share = (type: string) => perks.reduce((sum, p) => sum + (p.type === type ? p.value : 0), 0);
  stats.maxHp = Math.max(1, Math.round(stats.maxHp * (1 + share('max-hp-share')) * boons.reduce((m, b) => m * (1 + b.maxHpShare), 1)));
  stats.maxMana = Math.max(1, Math.round(stats.maxMana * (1 + share('max-mana-share'))));
  for (const p of perks) if (p.type === 'power-per-mana') stats.power += p.value * Math.floor(stats.maxMana / p.every!);
  for (const p of perks) if (p.type === 'stat-per') stats[p.stat!] += p.value * Math.max(0, Math.floor((stats[p.from!] - p.over!) / p.every!));
  stats.haste = Math.min(stats.haste, tuning.wizard.hasteCap);
  stats.critChance = Math.min(stats.critChance, tuning.wizard.critCap);
  const { style, points } = scoreStyle(weapon, armour, ring, learned);
  if (!styles[style].behaviour) throw new Error(`The ${style} style has no behaviour`);
  return {
    weapon, armour, ring, stats, style, stylePoints: points, perks, sets: active,
    spells: [...(weapon.spells ?? []).map(getSpell), ...(learned ? [learned] : [])], potions: kit.potions.map((p) => getPotion(p.potion)),
  };
}
