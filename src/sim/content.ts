import tuningJson from '../../data/tuning.json';
import itemsJson from '../../data/items.json';
import spellsJson from '../../data/spells.json';
import unitsJson from '../../data/units.json';
import potionsJson from '../../data/potions.json';
import stylesJson from '../../data/styles.json';
import kitsJson from '../../data/kits.json';
import roomsJson from '../../data/rooms.json';
import boonsJson from '../../data/boons.json';
import type {
  BoonDef, EnemyDef, ItemDef, LayoutDef, PotionDef, SpellDef, StyleDef, StyleId, SummonDef,
} from './types';

export const tuning = tuningJson;
export const items = itemsJson as ItemDef[];
export const spells = spellsJson as SpellDef[];
export const enemies = unitsJson.enemies as EnemyDef[];
export const summons = unitsJson.summons as SummonDef[];
export const potions = potionsJson as PotionDef[];
export const styles = stylesJson as Record<StyleId, StyleDef>;
export const kits = kitsJson;
export const boons = boonsJson as BoonDef[];
export const layouts = roomsJson.layouts as unknown as LayoutDef[];

export const TICK_MS = 1000 / tuning.ticksPerSecond;

function finder<T extends { id: string }>(kind: string, list: T[]) {
  const map = new Map(list.map((entry) => [entry.id, entry]));
  return (id: string): T => {
    const found = map.get(id);
    if (!found) throw new Error(`Unknown ${kind}: ${id}`);
    return found;
  };
}
export const getItem = finder('item', items);
export const getSpell = finder('spell', spells);
export const getEnemy = finder('enemy', enemies);
export const getSummon = finder('summon', summons);
export const getBoon = finder('boon', boons);
export const getLayout = finder('layout', layouts);
export const getPotion = finder('potion', potions);
