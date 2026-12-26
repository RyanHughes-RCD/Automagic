import tuningJson from '../../data/tuning.json';
import itemsJson from '../../data/items.json';
import spellsJson from '../../data/spells.json';
import unitsJson from '../../data/units.json';
import potionsJson from '../../data/potions.json';
import stylesJson from '../../data/styles.json';
import kitsJson from '../../data/kits.json';
import roomsJson from '../../data/rooms.json';
import effectsJson from '../../data/effects.json';
import setsJson from '../../data/sets.json';
import bonusesJson from '../../data/bonuses.json';
import skillsJson from '../../data/skills.json';
import baseJson from '../../data/base.json';
import lootJson from '../../data/loot.json';
import mapsJson from '../../data/maps.json';
import modifiersJson from '../../data/modifiers.json';
import boonsJson from '../../data/boons.json';
import type {
  BoonDef, BranchDef, EffectDef, EnemyDef, ItemDef, LayoutDef, MapDef, Material, ModifierDef, PotionDef, Slot, Rarity, SetDef, SkillNode, SpellDef, StatId, StyleDef, StyleId, SummonDef,
} from './types';

export const tuning = tuningJson;
export const items = itemsJson as unknown as ItemDef[];
export const spells = spellsJson as unknown as SpellDef[];
export const enemies = unitsJson.enemies as unknown as EnemyDef[];
export const summons = unitsJson.summons as SummonDef[];
export const potions = potionsJson as unknown as PotionDef[];
export const styles = stylesJson as Record<StyleId, StyleDef>;
export const kits = kitsJson;
export const effects = effectsJson as unknown as EffectDef[];
export const sets = setsJson as unknown as Record<string, SetDef>;
export const bonusRules = bonusesJson as unknown as {
  count: Record<Rarity, number>; effects: Partial<Record<Rarity, number>>; rolls: Record<StatId, [number, number]>;
};
export const maps = mapsJson as MapDef[];
export const modifiers = modifiersJson as ModifierDef[];
export type LootSource = keyof typeof lootJson.rarityOdds;
export const lootRules = lootJson as unknown as Omit<typeof lootJson, 'craft' | 'slotMaterial' | 'itemRating'> & {
  craft: Record<Rarity, { material: number; dust: number; cores: number; minutes: number; odds: number[] }>;
  slotMaterial: Record<Slot | 'potion', Material>;
  itemRating: Record<Rarity, number>;
};
export const branches: BranchDef[] = skillsJson.branches;
export const skillNodes = skillsJson.nodes as unknown as SkillNode[];
export type Cost = Partial<Record<Material | 'dust' | 'cores', number>>;
export type StationId = 'foundry' | 'forge' | 'gemcrafter' | 'brewery';
export type BuildingId = 'vault' | 'observatory' | 'yard' | 'grimoire';
export const baseRules = baseJson as unknown as {
  stations: { id: StationId; name: string; slot: Slot | 'potion' }[];
  stationLevels: { cost: { main?: number; cores?: number }; bump: number; unlocks: Rarity[] }[];
  refillShare: number;
  buildings: { id: BuildingId; name: string; text: string; unit: string; values: number[]; costs: Cost[] }[];
};
export const RARITIES: Rarity[] = ['common', 'uncommon', 'rare', 'legendary', 'exotic', 'celestial'];
export type Difficulty = keyof typeof tuningJson.difficulty;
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
export const getEffect = finder('effect', effects);
export const getNode = finder('skill', skillNodes);
export const getMap = finder('map', maps);
export const getModifier = finder('modifier', modifiers);
export const getBoon = finder('boon', boons);
export const getLayout = finder('layout', layouts);
export const getPotion = finder('potion', potions);
