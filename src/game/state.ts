import { getEnemy, getItem, getMap, kits, lootRules, tuning, type Difficulty } from '../sim/content';
import { buildLoadout, freshPotion, plainGear, type Kit } from '../sim/loadout';
import { Rng } from '../sim/rng';
import { Run, type Choice, type RunConfig } from '../sim/run';
import type { Gear, Material, PotionStack, Rarity, Slot } from '../sim/types';

export const SAVE_VERSION = 1;
export const SLOTS: Slot[] = ['weapon', 'armour', 'ring'];
export const MATERIALS: Material[] = ['timber', 'ore', 'crystal', 'herbs'];
export const SHELF_SLOTS = 10;

export interface Bank extends Record<Material, number> { dust: number; cores: number }
export interface SavedRun { config: RunConfig; choices: Choice[]; check: { phase: Run['phase']; cleared: number; hp: number } }
export interface Save {
  version: number;
  nextUid: number;
  /** Source of every future seed, so reloading can't reroll anything. */
  luck: number;
  /** All gear, worn or not. The starter kit is free and never stored. */
  gear: Gear[];
  potions: PotionStack[];
  /** Uids. Null means the free starter item. */
  worn: Record<Slot, number | null>;
  /** Uids. The first slot falls back to the free potion, and the second stays empty. */
  belt: [number | null, number | null];
  bank: Bank;
  run: SavedRun | null;
  /** Drops waiting to be kept or scrapped after an extraction. */
  unpack: { gear: Gear[]; potions: PotionStack[] } | null;
  /** Bosses beaten in a row, per map. Unlocks contracts. */
  deepest: Record<string, number>;
  /** Enemies seen so far, for the bestiary and the training yard. */
  met: string[];
  counts: { runs: number; extractions: number; deaths: number };
}

export const newSave = (luck: number): Save => ({
  version: SAVE_VERSION, nextUid: 1, luck, gear: [], potions: [],
  worn: { weapon: null, armour: null, ring: null }, belt: [null, null],
  bank: { timber: 0, ore: 0, crystal: 0, herbs: 0, dust: 0, cores: 0 },
  run: null, unpack: null, deepest: {}, met: [], counts: { runs: 0, extractions: 0, deaths: 0 },
});

export interface Setup { map: string; difficulty: Difficulty; contract: number }

/** Everything that lasts between runs. Knows nothing about the screen or where saves live. */
export class Game {
  run: Run | null = null;
  /** Why an unfinished run couldn't be picked up again. */
  notice: string | null = null;

  constructor(public save: Save, private readonly onSave: (save: Save) => void = () => {}) { this.resume(); }

  commit() { this.onSave(this.save); }

  private nextSeed(): number {
    const rng = new Rng(this.save.luck);
    const seed = Math.floor(rng.next() * 2 ** 32);
    this.save.luck = Math.floor(rng.next() * 2 ** 32);
    return seed;
  }
  private newUid() { return this.save.nextUid++; }

  // --- Kit --------------------------------------------------------------------

  get vaultSlots() { return tuning.base.vaultSlots[0]; }
  get freeSlots() { return this.vaultSlots - this.save.gear.length; }
  gear(uid: number | null) { return uid === null ? undefined : this.save.gear.find((g) => g.uid === uid); }
  potion(uid: number | null) { return uid === null ? undefined : this.save.potions.find((p) => p.uid === uid); }
  isWorn(uid: number) { return SLOTS.some((s) => this.save.worn[s] === uid); }

  worn(slot: Slot): Gear { return this.gear(this.save.worn[slot]) ?? plainGear(slot === 'weapon' ? kits.weapons[0] : kits[slot]); }
  /** The kit a run would start with, optionally with one item swapped in. */
  kit(swap?: Gear): Kit {
    const kit: Kit = { weapon: this.worn('weapon'), armour: this.worn('armour'), ring: this.worn('ring'), potions: this.belt() };
    if (swap) kit[getItem(swap.item).slot] = swap;
    return kit;
  }
  belt(): PotionStack[] {
    const [first, second] = this.save.belt.map((uid) => this.potion(uid));
    return [first ?? freshPotion(kits.potions[0]), second].filter((p): p is PotionStack => !!p);
  }

  equip(slot: Slot, uid: number | null) {
    if (uid !== null && (!this.gear(uid) || getItem(this.gear(uid)!.item).slot !== slot)) throw new Error('That item does not fit there');
    this.save.worn[slot] = uid;
    this.commit();
  }
  setBelt(index: 0 | 1, uid: number | null) {
    if (uid !== null && this.save.belt[1 - index] === uid) this.save.belt[1 - index] = null;
    this.save.belt[index] = uid;
    this.commit();
  }
  toggleLock(uid: number) {
    const gear = this.gear(uid);
    if (gear) { gear.locked = !gear.locked; this.commit(); }
  }

  /** A quarter of what a craft at this rarity costs. Boss cores are never returned. */
  scrapValue(slot: Slot | 'potion', rarity: Rarity) {
    const cost = lootRules.craft[rarity];
    return { material: lootRules.slotMaterial[slot], amount: Math.floor(cost.material * lootRules.scrapShare), dust: Math.floor(cost.dust * lootRules.scrapShare) };
  }
  private payScrap(slot: Slot | 'potion', rarity: Rarity) {
    const { material, amount, dust } = this.scrapValue(slot, rarity);
    this.save.bank[material] += amount;
    this.save.bank.dust += dust;
  }
  scrap(uid: number) {
    const gear = this.gear(uid);
    if (!gear || gear.locked) return;
    this.payScrap(getItem(gear.item).slot, gear.rarity);
    this.save.gear = this.save.gear.filter((g) => g !== gear);
    for (const slot of SLOTS) if (this.save.worn[slot] === uid) this.save.worn[slot] = null;
    this.commit();
  }
  /** Empties a shelf place. Potions pay nothing. */
  pourAway(uid: number) {
    this.save.potions = this.save.potions.filter((p) => p.uid !== uid);
    this.save.belt = this.save.belt.map((b) => (b === uid ? null : b)) as Save['belt'];
    this.commit();
  }

  // --- Unpacking ----------------------------------------------------------------

  keepGear(index: number) {
    const { unpack } = this.save;
    if (!unpack || this.freeSlots <= 0) return;
    this.save.gear.push(...unpack.gear.splice(index, 1).map((g) => ({ ...g, uid: this.newUid() })));
    this.commit();
  }
  scrapDrop(index: number) {
    for (const g of this.save.unpack?.gear.splice(index, 1) ?? []) this.payScrap(getItem(g.item).slot, g.rarity);
    this.commit();
  }
  keepPotion(index: number) {
    const { unpack } = this.save;
    if (!unpack || this.save.potions.length >= SHELF_SLOTS) return;
    this.save.potions.push(...unpack.potions.splice(index, 1).map((p) => ({ ...p, uid: this.newUid() })));
    this.commit();
  }
  leavePotion(index: number) { this.save.unpack?.potions.splice(index, 1); this.commit(); }
  closeUnpack() { this.save.unpack = null; this.commit(); }

  // --- Runs -----------------------------------------------------------------------

  /** Contracts open one iteration past the deepest boss beaten on that map. */
  maxContract(map: string) { return (this.save.deepest[map] ?? 0) + 1; }

  startRun(setup: Setup): Run {
    if (this.save.run) throw new Error('A run is already under way');
    const { map, difficulty, contract } = setup;
    getMap(map);
    const config: RunConfig = { seed: this.nextSeed(), kit: structuredClone(this.kit()), map, difficulty, contract: Math.min(contract, this.maxContract(map)) };
    this.run = new Run(config);
    this.save.counts.runs++;
    this.saveRun();
    return this.run;
  }

  /** Call after every room and decision. */
  saveRun() {
    const { run } = this;
    if (!run) return;
    for (const u of run.fight?.units ?? []) if (u.kind === 'enemy' && !this.save.met.includes(u.defId)) this.save.met.push(u.defId);
    this.save.run = { config: run.config, choices: [...run.choices], check: { phase: run.phase, cleared: run.cleared, hp: Math.round(run.carry.hp * 100) } };
    this.commit();
  }

  /** Rebuilds an unfinished run. An interrupted fight starts again from its seed, so closing the app can't undo a loss. */
  private resume() {
    const saved = this.save.run;
    if (!saved) return;
    try {
      const run = Run.replay(saved.config, saved.choices);
      // A fight that ended just before the app closed was already saved as finished.
      if (run.phase === 'fight' && saved.check.phase !== 'fight') run.finishFight();
      if (run.phase !== saved.check.phase || run.cleared !== saved.check.cleared || Math.round(run.carry.hp * 100) !== saved.check.hp) throw new Error('The rules changed');
      this.run = run;
    } catch {
      this.save.run = null;
      this.notice = 'The game was updated during your run, so the run was called off. You kept your whole kit.';
      this.commit();
    }
  }

  /** Banks an extraction or takes everything a death costs. Call once, when the recap is closed. */
  finishRun() {
    const { run, save } = this;
    if (!run || (run.phase !== 'dead' && run.phase !== 'extracted')) return;
    const { map } = run.config;
    save.deepest[map] = Math.max(save.deepest[map] ?? 0, run.bossesBeaten);
    if (run.phase === 'extracted') this.bankRun(run);
    else this.loseKit();
    save.run = null;
    this.run = null;
    this.commit();
  }

  private bankRun(run: Run) {
    const { save } = this;
    const scale = 1 + run.contractBonus;
    for (const m of MATERIALS) save.bank[m] += Math.round((run.loot.materials[m] ?? 0) * scale);
    save.bank.dust += Math.round(run.loot.dust * scale);
    save.bank.cores += run.loot.cores;
    // Drunk charges stay drunk.
    this.beltUids().forEach((uid, i) => { const p = this.potion(uid); if (p) p.charges = run.carry.charges[i]; });
    if (run.loot.gear.length || run.loot.potions.length) save.unpack = { gear: run.loot.gear, potions: run.loot.potions };
    save.counts.extractions++;
  }
  /** Shelf uids in the order `belt()` lists them. */
  private beltUids(): (number | null)[] {
    const [first, second] = this.save.belt;
    return this.potion(second) ? [first, second] : [first];
  }

  private loseKit() {
    const { save } = this;
    save.gear = save.gear.filter((g) => !this.isWorn(g.uid));
    save.potions = save.potions.filter((p) => !save.belt.includes(p.uid));
    save.worn = { weapon: null, armour: null, ring: null };
    save.belt = [null, null];
    save.counts.deaths++;
  }

  /** Enemies the training yard can copy. */
  dummies(): string[] { return this.save.met.filter((id) => !getEnemy(id).behaviour.boss); }

  /** Item level alone. Says nothing about synergy. */
  get kitRating() { return SLOTS.reduce((sum, slot) => sum + lootRules.itemRating[this.worn(slot).rarity], 0); }
  get loadout() { return buildLoadout(this.kit()); }
}
