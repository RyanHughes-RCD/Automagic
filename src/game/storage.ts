import { getEffect, getEnemy, getItem, getNode, getPotion } from '../sim/content';
import { defaultSettings, newSave, SAVE_VERSION, type Save } from './state';

const KEY = 'automagic.save';
/** An unreadable save is set aside here instead of being overwritten. */
const BROKEN_KEY = 'automagic.save.broken';

/** Upgrades from version N to N + 1 go here, keyed by N. */
const migrations: Record<number, (old: Record<string, unknown>) => Record<string, unknown>> = {};

/** Checks a save and brings it up to date. Throws if it can't be used. */
export function parseSave(text: string): Save {
  let data = JSON.parse(text) as Record<string, unknown>;
  if (!data || typeof data !== 'object' || typeof data.version !== 'number') throw new Error('This isn’t an Automagic save');
  if (data.version > SAVE_VERSION) throw new Error('This save comes from a newer version of the game');
  while ((data.version as number) < SAVE_VERSION) {
    const step = migrations[data.version as number];
    if (!step) throw new Error('This save is too old to use');
    data = step(data);
  }
  const save = { ...newSave(1), ...data } as Save;
  if (!Array.isArray(save.gear) || !Array.isArray(save.potions) || !Array.isArray(save.belt)) throw new Error('This save is damaged');
  // Unknown IDs throw here, before the game relies on them.
  for (const g of [...save.gear, ...(save.unpack?.gear ?? [])]) { getItem(g.item); g.effects.forEach(getEffect); }
  for (const p of [...save.potions, ...(save.unpack?.potions ?? [])]) getPotion(p.potion);
  save.settings = { ...defaultSettings, ...save.settings };
  save.met.forEach(getEnemy);
  for (const b of save.builds) b.nodes.forEach(getNode);
  return save;
}

const freshLuck = () => Math.floor(Math.random() * 2 ** 32);

export function loadSave(): { save: Save; notice: string | null } {
  let text: string | null = null;
  try { text = localStorage.getItem(KEY); } catch { return { save: newSave(freshLuck()), notice: 'This browser is blocking storage, so progress won’t be saved.' }; }
  if (!text) return { save: newSave(freshLuck()), notice: null };
  try { return { save: parseSave(text), notice: null }; } catch (error) {
    try { localStorage.setItem(BROKEN_KEY, text); } catch { /* Nothing more can be done. */ }
    return { save: newSave(freshLuck()), notice: `The save couldn’t be read: ${(error as Error).message}. A new game was started and the old save was set aside.` };
  }
}

/** Returns false if the browser refused. */
export function storeSave(save: Save): boolean {
  try { localStorage.setItem(KEY, JSON.stringify(save)); return true; } catch { return false; }
}
