import {
  baseRules, getEnemy, getItem, getMap, getNode, getPotion, kits, lootRules, skillNodes, tuning,
  type BuildingId, type Cost, type Difficulty, type StationId,
} from '../sim/content';
import { buildLoadout, freshPotion, plainGear, type Kit } from '../sim/loadout';
import { makeGear, makePotion, rollRarity } from '../sim/loot';
import { Rng } from '../sim/rng';
import { Run, type Choice, type RunConfig } from '../sim/run';
import type { Gear, Material, PotionStack, Rarity, Slot } from '../sim/types';

export const SAVE_VERSION = 1;
export const SLOTS: Slot[] = ['weapon', 'armour', 'ring'];
export const MATERIALS: Material[] = ['timber', 'ore', 'crystal', 'herbs'];
export const SHELF_SLOTS = 10;

export interface Bank extends Record<Material, number> { dust: number; cores: number }
export interface Settings { sound: boolean; slowMotion: boolean; reducedMotion: boolean; autoPath: 'off' | 'safe' | 'rich'; speed: number }
export const defaultSettings: Settings = { sound: true, slowMotion: true, reducedMotion: false, autoPath: 'off', speed: 1 };
export interface Build { name: string; nodes: string[]; learned: string | null }
export interface Craft {
  target: Rarity; startedAt: number; endsAt: number;
  /** Rolled when the craft starts, and hidden until it is opened. */
  result: { gear?: Gear; potion?: PotionStack };
}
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
  xp: { bar: number; points: number };
  builds: Build[]; build: number;
  /** Shared by every build. The price never resets. */
  respecs: number;
  stations: Record<StationId, number>;
  /** Upgrades bought, from 0. */
  buildings: Record<BuildingId, number>;
  crafts: Partial<Record<StationId, Craft>>;
  settings: Settings;
  counts: { runs: number; extractions: number; deaths: number };
}

export const newSave = (luck: number): Save => ({
  version: SAVE_VERSION, nextUid: 1, luck, gear: [], potions: [],
  worn: { weapon: null, armour: null, ring: null }, belt: [null, null],
  bank: { timber: 0, ore: 0, crystal: 0, herbs: 0, dust: 0, cores: 0 },
  run: null, unpack: null, deepest: {}, met: [], xp: { bar: 0, points: 0 }, builds: [{ name: 'Build 1', nodes: [], learned: null }], build: 0, respecs: 0,
  stations: { foundry: 1, forge: 1, gemcrafter: 1, brewery: 1 }, buildings: { vault: 0, observatory: 0, yard: 0, grimoire: 0 }, crafts: {}, settings: { ...defaultSettings }, counts: { runs: 0, extractions: 0, deaths: 0 },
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

  /** What a building currently gives. */
  building(id: BuildingId): number { return baseRules.buildings.find((b) => b.id === id)!.values[this.save.buildings[id]]; }
  get vaultSlots() { return this.building('vault'); }
  /** Gear being crafted already holds its slot. */
  get freeSlots() { return this.vaultSlots - this.save.gear.length - Object.values(this.save.crafts).filter((c) => c.result.gear).length; }
  get freeShelf() { return SHELF_SLOTS - this.save.potions.length - Object.values(this.save.crafts).filter((c) => c.result.potion).length; }
  gear(uid: number | null) { return uid === null ? undefined : this.save.gear.find((g) => g.uid === uid); }
  potion(uid: number | null) { return uid === null ? undefined : this.save.potions.find((p) => p.uid === uid); }
  isWorn(uid: number) { return SLOTS.some((s) => this.save.worn[s] === uid); }

  worn(slot: Slot): Gear { return this.gear(this.save.worn[slot]) ?? plainGear(slot === 'weapon' ? kits.weapons[0] : kits[slot]); }
  /** The kit a run would start with, optionally with one item swapped in. */
  kit(swap?: Gear): Kit {
    const kit: Kit = { weapon: this.worn('weapon'), armour: this.worn('armour'), ring: this.worn('ring'), potions: this.belt(), skills: this.build.nodes, learned: this.build.learned };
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

  // --- Skills ---------------------------------------------------------------------

  get build(): Build { return this.save.builds[this.save.build]; }
  get pointsLeft() { return this.save.xp.points - this.build.nodes.length; }
  /** XP needed to fill the current bar. Early bars are shorter. */
  barSize(points = this.save.xp.points) { const { barStart, barPerPoint, barMost } = tuning.skills; return Math.min(barMost, barStart + barPerPoint * points); }
  get respecPrice() { return tuning.skills.respecStep * (this.save.respecs + 1); }

  /** A node opens once the build holds any node from the tier before it in the same branch. */
  canLearn(id: string): 'yes' | 'owned' | 'no-points' | 'locked' {
    const node = getNode(id);
    if (this.build.nodes.includes(id)) return 'owned';
    if (node.tier > 1 && !skillNodes.some((n) => n.branch === node.branch && n.tier === node.tier - 1 && this.build.nodes.includes(n.id))) return 'locked';
    return this.pointsLeft > 0 ? 'yes' : 'no-points';
  }
  learn(id: string) {
    if (this.canLearn(id) !== 'yes') return;
    this.build.nodes.push(id);
    const { spell } = getNode(id);
    if (spell && !this.build.learned) this.build.learned = spell;
    this.commit();
  }
  useSpell(spell: string | null) {
    if (spell && !this.build.nodes.some((n) => getNode(n).spell === spell)) return;
    this.build.learned = spell;
    this.commit();
  }
  respec() {
    if (!this.build.nodes.length || this.save.bank.dust < this.respecPrice) return;
    this.save.bank.dust -= this.respecPrice;
    this.save.respecs++;
    Object.assign(this.build, { nodes: [], learned: null });
    this.commit();
  }
  get buildSlots() { return this.building('grimoire'); }
  pickBuild(index: number) {
    if (index < 0 || index >= this.buildSlots) return;
    while (this.save.builds.length <= index) this.save.builds.push({ name: `Build ${this.save.builds.length + 1}`, nodes: [], learned: null });
    this.save.build = index;
    this.commit();
  }
  nameBuild(name: string) { this.build.name = name.trim().slice(0, 20) || this.build.name; this.commit(); }

  /** Where the XP bar would stand after banking or losing a run's XP. */
  settleXp(earned: number, died: boolean, difficulty: Difficulty) {
    const { maxPoints, dustPerExtraBar } = tuning.skills;
    let { bar, points } = this.save.xp;
    let dust = 0;
    bar += earned;
    // A filled bar is safe at once. Only what is left over stays at risk.
    while (bar >= this.barSize(points)) {
      bar -= this.barSize(points);
      if (points < maxPoints) points++; else dust += dustPerExtraBar;
    }
    const lost = died ? bar * tuning.difficulty[difficulty].xpLoss : 0;
    return { bar: bar - lost, points, dust, lost };
  }

  // --- Base -------------------------------------------------------------------------

  canPay(cost: Cost) { return Object.entries(cost).every(([key, n]) => this.save.bank[key as keyof Bank] >= n); }
  private pay(cost: Cost) { for (const [key, n] of Object.entries(cost)) this.save.bank[key as keyof Bank] -= n; }

  nextBuildingCost(id: BuildingId): Cost | null { return baseRules.buildings.find((b) => b.id === id)!.costs[this.save.buildings[id]] ?? null; }
  upgradeBuilding(id: BuildingId) {
    const cost = this.nextBuildingCost(id);
    if (!cost || !this.canPay(cost)) return;
    this.pay(cost);
    this.save.buildings[id]++;
    this.commit();
  }

  private slotOf(id: StationId) { return baseRules.stations.find((s) => s.id === id)!.slot; }
  mainMaterial(id: StationId): Material { return lootRules.slotMaterial[this.slotOf(id)]; }
  nextStationCost(id: StationId): Cost | null {
    const level = baseRules.stationLevels[this.save.stations[id]];
    if (!level) return null;
    return { [this.mainMaterial(id)]: level.cost.main, ...(level.cost.cores ? { cores: level.cost.cores } : {}) };
  }
  upgradeStation(id: StationId) {
    const cost = this.nextStationCost(id);
    if (!cost || !this.canPay(cost)) return;
    this.pay(cost);
    this.save.stations[id]++;
    this.commit();
  }
  targets(id: StationId): Rarity[] { return baseRules.stationLevels.slice(0, this.save.stations[id]).flatMap((l) => l.unlocks); }
  bump(id: StationId) { return baseRules.stationLevels[this.save.stations[id] - 1].bump; }
  craftCost(id: StationId, target: Rarity): Cost {
    const { material, dust, cores } = lootRules.craft[target];
    return { [this.mainMaterial(id)]: material, dust, ...(cores ? { cores } : {}) };
  }
  /** Chance of each result in percent, with the station's bump included. */
  craftOdds(id: StationId, target: Rarity): number[] {
    const { odds } = lootRules.craft[target];
    const total = odds.reduce((a, b) => a + b, 0), bump = this.bump(id);
    return odds.map((n, i) => (100 * (n * (i === odds.length - 1 ? 1 : 1 - bump) + (i ? odds[i - 1] * bump : 0))) / total);
  }

  /** Null if the craft can start, or the reason it can't. */
  craftBlocked(id: StationId, target: Rarity): string | null {
    if (this.save.crafts[id]) return 'This station is busy';
    if (!this.targets(id).includes(target)) return 'Upgrade the station first';
    if (this.slotOf(id) === 'potion' ? this.freeShelf <= 0 : this.freeSlots <= 0) return this.slotOf(id) === 'potion' ? 'The potion shelf is full' : 'The vault is full';
    return this.canPay(this.craftCost(id, target)) ? null : 'Not enough materials';
  }
  startCraft(id: StationId, target: Rarity, now: number) {
    if (this.craftBlocked(id, target)) return;
    this.pay(this.craftCost(id, target));
    const rng = new Rng(this.nextSeed()), slot = this.slotOf(id);
    const rarity = rollRarity(rng, lootRules.craft[target].odds, this.bump(id));
    const result = slot === 'potion' ? { potion: makePotion(rng, rarity) } : { gear: makeGear(rng, slot, rarity) };
    this.save.crafts[id] = { target, startedAt: now, endsAt: now + lootRules.craft[target].minutes * 60_000, result };
    this.commit();
  }
  isReady(id: StationId, now: number) { const c = this.save.crafts[id]; return !!c && now >= c.endsAt; }
  /** Moves a finished craft into the vault or onto the shelf, and returns it for the reveal. */
  openCraft(id: StationId, now: number): Craft['result'] | null {
    const craft = this.save.crafts[id];
    if (!craft || !this.isReady(id, now)) return null;
    const uid = this.newUid();
    delete this.save.crafts[id];
    const { gear, potion } = craft.result;
    const result = gear ? { gear: { ...gear, uid } } : { potion: { ...potion!, uid } };
    if (result.gear) this.save.gear.push(result.gear);
    if (result.potion) this.save.potions.push(result.potion);
    this.commit();
    return result;
  }

  /** Herbs to refill every used charge of a potion. */
  refillCost(p: PotionStack) {
    const def = getPotion(p.potion);
    return (def.charges - p.charges) * Math.ceil(lootRules.craft[def.rarity].material * baseRules.refillShare);
  }
  refill(uid: number) {
    const p = this.potion(uid);
    if (!p || this.save.bank.herbs < this.refillCost(p)) return;
    this.save.bank.herbs -= this.refillCost(p);
    p.charges = getPotion(p.potion).charges;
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
    if (!unpack || this.freeShelf <= 0) return;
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
    const config: RunConfig = { seed: this.nextSeed(), kit: structuredClone(this.kit()), map, difficulty, contract: Math.min(contract, this.maxContract(map)), hiddenShare: this.hiddenShare };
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
    const { bar, points, dust } = this.settleXp(run.loot.xp, run.phase === 'dead', run.difficulty);
    save.xp = { bar, points };
    save.bank.dust += dust;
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

  get hiddenShare() {
    const skill = this.loadout.perks.reduce((sum, p) => sum + (p.type === 'hidden-share' ? p.value : 0), 0);
    return Math.max(0, this.building('observatory') / 100 + skill);
  }
  /** Enemies the training yard can copy, oldest acquaintance first. */
  dummies(): string[] { return this.save.met.filter((id) => !getEnemy(id).behaviour.boss).slice(0, this.building('yard')); }

  /** Item level and spent skill points. Says nothing about synergy. */
  get kitRating() { return Math.round(SLOTS.reduce((sum, slot) => sum + lootRules.itemRating[this.worn(slot).rarity], 0) + this.build.nodes.length * tuning.itemRatingPerPoint); }
  get loadout() { return buildLoadout(this.kit()); }
}
