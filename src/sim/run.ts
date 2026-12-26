import { boons as allBoons, getItem, getMap, getPotion, getSpell, layouts, lootRules, modifiers, spells, tuning, type Difficulty, type LootSource } from './content';
import { Fight, finish, pickLayout, summarise, type Carry } from './fight';
import { buildLoadout, type Kit } from './loadout';
import { rollDrops } from './loot';
import { Rng } from './rng';
import type { BoonDef, FightEvent, Gear, Material, ModifierDef, PotionStack, RoomKind } from './types';

export type DoorKind = 'combat' | 'elite' | 'treasure' | 'heal' | 'spring' | 'shrine' | 'boss';
export interface Door {
  kind: DoorKind;
  /** Shown as "?" on the map and the door. */
  hidden: boolean;
  /** Decided in advance, so scouting and saves agree. */
  layout: string; seed: number; mimic: boolean; boon: string;
}
export interface Loot { materials: Partial<Record<Material, number>>; dust: number; cores: number; gear: Gear[]; potions: PotionStack[]; xp: number }
export interface RunConfig {
  seed: number; kit: Kit; map: string; difficulty?: Difficulty;
  /** 0 opens every gate. 1 and up opens only the boss gate of that iteration and later ones. */
  contract?: number;
  /** Share of doors shown as "?". */
  hiddenShare?: number;
}
/** The only choices a player makes. A seed, a kit and these replay a whole run. */
export type Choice = { door: number } | 'push' | 'extract';
export interface RoomLog { room: number; kind: DoorKind | 'mimic'; hpBefore: number; hpAfter: number; seconds: number; note: string }
/** Totals for the recap. */
export interface Tally { damage: Record<string, number>; healing: Record<string, number>; mana: number; taken: Record<string, number> }

const { run: rules, difficulty } = tuning;
const isFight = (kind: DoorKind) => kind === 'combat' || kind === 'elite' || kind === 'boss';

/** One trip into a map, from the first door to extraction or death. Knows nothing about the screen. */
export class Run {
  readonly difficulty: Difficulty;
  readonly roomsPerStretch: number;
  /** Rooms in one iteration, ending with its boss. */
  readonly totalRooms: number;
  readonly contract: number;
  readonly choices: Choice[] = [];
  readonly log: RoomLog[] = [];
  readonly boons: BoonDef[] = [];
  readonly loot: Loot = { materials: {}, dust: 0, cores: 0, gear: [], potions: [], xp: 0 };
  readonly tally: Tally = { damage: {}, healing: {}, mana: 0, taken: {} };
  /** Twists added by iterations 2 and up. */
  readonly modifiers: ModifierDef[] = [];
  /** Shown at a boss gate, and added by pushing past it. */
  nextModifier: ModifierDef | null = null;
  /** Damage earned from rooms cleared without a scratch. */
  runDamage = 0;
  phase: 'doors' | 'fight' | 'gate' | 'extracted' | 'dead' = 'doors';
  /** Doors for every room of the current stretch, or of the next one while at a gate. */
  stretch: Door[][];
  /** Rooms cleared so far. */
  cleared = 0;
  fight: Fight | null = null;
  killedBy: string | null = null;
  /** The hit that ended the run, and the HP it had to get through. */
  lastBlow: { damage: number; hp: number } | null = null;
  carry: Carry;
  private readonly rng: Rng;
  private room: Door | null = null;

  constructor(readonly config: RunConfig) {
    this.difficulty = config.difficulty ?? 'easy';
    this.contract = config.contract ?? 0;
    this.roomsPerStretch = difficulty[this.difficulty].roomsPerStretch;
    this.totalRooms = this.roomsPerStretch * rules.stretchesPerIteration;
    this.rng = new Rng(config.seed);
    const loadout = buildLoadout(config.kit);
    this.carry = { hp: loadout.stats.maxHp, mana: loadout.stats.maxMana, charges: config.kit.potions.map((p) => p.charges), summons: [], shield: 0, undyingUsed: false };
    this.stretch = this.planStretch();
  }

  /** Rebuilds a run by replaying its choices. An interrupted fight starts again from its seed. */
  static replay(config: RunConfig, choices: Choice[]): Run {
    const run = new Run(config);
    for (const choice of choices) {
      run.finishFight();
      run.choose(choice);
    }
    return run;
  }

  get loadout() { return buildLoadout(this.config.kit, this.boons); }
  get doors(): Door[] { return this.stretch[this.cleared % this.roomsPerStretch]; }
  /** Iteration of the room ahead, or of the one just finished while at a boss gate. */
  get iteration() { return Math.floor((this.cleared - (this.atBoss && this.phase !== 'doors' ? 1 : 0)) / this.totalRooms) + 1; }
  get bossesBeaten() { return Math.floor(this.cleared / this.totalRooms); }
  get nextIsBoss() { return this.cleared % this.totalRooms === this.totalRooms - 1; }
  /** Standing at the gate behind a fallen boss. */
  get atBoss() { return this.cleared > 0 && this.cleared % this.totalRooms === 0; }

  /** What the contract adds to materials and dust if the wizard walks out now. */
  get contractBonus() {
    if (!this.contract) return 0;
    const { bonus, perIterationBeyond, perBossPastContract } = lootRules.contracts;
    return contractBonus(this.contract, bonus, perIterationBeyond) + Math.max(0, this.bossesBeaten - this.contract) * perBossPastContract;
  }
  get bumpChance() {
    const { bumpPerStretch, bumpFromContract, bumpCap, contracts } = lootRules;
    const stretches = Math.floor(this.cleared / this.roomsPerStretch);
    return Math.min(bumpCap, difficulty[this.difficulty].bump + bumpPerStretch * stretches
      + bumpFromContract * contractBonus(this.contract, contracts.bonus, contracts.perIterationBeyond));
  }

  choose(choice: Choice) {
    if (choice === 'push' || choice === 'extract') {
      if (this.phase !== 'gate' ) throw new Error(`Can't ${choice} now`);
      this.choices.push(choice);
      if (choice === 'extract') { this.phase = 'extracted'; return; }
      if (this.nextModifier) { this.modifiers.push(this.nextModifier); this.nextModifier = null; }
      this.phase = 'doors';
      return;
    }
    const door = this.phase === 'doors' ? this.doors[choice.door] : undefined;
    if (!door) throw new Error('No such door');
    this.choices.push(choice);
    this.enter(door);
  }

  private enter(door: Door) {
    this.room = door;
    if (isFight(door.kind) || (door.kind === 'treasure' && door.mimic)) {
      const kind: RoomKind = door.kind === 'treasure' ? 'mimic' : (door.kind as RoomKind);
      this.fight = new Fight({ seed: door.seed, kit: this.config.kit, room: { kind, layout: door.layout }, carry: this.carry, boons: this.boons,
        difficulty: this.difficulty, iteration: this.iteration, modifiers: this.modifiers, runDamage: this.runDamage });
      this.phase = 'fight';
      return;
    }
    const before = this.carry.hp;
    const { stats } = this.loadout;
    let note = '';
    switch (door.kind) {
      case 'heal': {
        this.carry.hp = Math.min(stats.maxHp, before + stats.maxHp * rules.healShare * (stats.healing / 100) * (1 + this.modifier('healing')) * (1 + this.perk('door-restore')));
        note = `Restored ${Math.round(this.carry.hp - before)} HP`;
        break;
      }
      case 'spring': this.carry.mana = Math.min(stats.maxMana, this.carry.mana + stats.maxMana * (1 + this.perk('door-restore'))); note = `Mana at ${Math.round(this.carry.mana)}`; break;
      case 'shrine': {
        const boon = allBoons.find((b) => b.id === door.boon)!;
        this.boons.push(boon);
        const after = this.loadout.stats;
        this.carry.hp = Math.min(this.carry.hp, after.maxHp);
        this.carry.mana = Math.min(this.carry.mana, after.maxMana);
        note = `${boon.name}: ${boon.text}`;
        break;
      }
      default: note = this.reward('treasure', door.seed);
    }
    if (door.kind !== 'treasure') this.loot.xp += this.xpFor('other');
    this.completeRoom(door.kind, before, 0, note);
  }

  /** Runs any unfinished fight to its end, then moves on. The screen calls this once its fight is over. */
  finishFight() {
    const { fight, room } = this;
    if (this.phase !== 'fight' || !fight || !room) return;
    finish(fight);
    const result = summarise(fight);
    const kind = room.kind === 'treasure' ? 'mimic' : room.kind;
    this.count(fight);
    this.carry = fight.carry();
    this.fight = null;
    if (!result.won) {
      this.phase = 'dead';
      this.killedBy = result.killedBy;
      const blow = fight.events.filter((e) => e.type === 'hit' && e.target === fight.wizard.id).at(-1);
      if (blow?.type === 'hit') this.lastBlow = { damage: blow.hpLost + blow.absorbed, hp: blow.hpLost };
      this.log.push({ room: this.cleared + 1, kind, hpBefore: result.startHp, hpAfter: 0, seconds: result.seconds, note: `Killed by ${result.killedBy}` });
      return;
    }
    const untouched = this.loadout.perks.find((p) => p.type === 'untouched');
    if (untouched && result.hpLost === 0) this.runDamage = Math.min(untouched.max!, this.runDamage + untouched.value);
    this.completeRoom(kind, result.startHp, result.seconds, this.reward(kind as LootSource, room.seed));
  }

  private modifier(type: string) {
    return this.modifiers.reduce((sum, m) => sum + m.perks.reduce((n, p) => (p.type === type ? n + p.value : n), 0), 0);
  }
  private xpFor(kind: keyof typeof rules.xp) { return rules.xp[kind] * difficulty[this.difficulty].rewards * (1 + this.perk('xp-share')); }
  private perk(type: string) { return this.loadout.perks.reduce((sum, p) => sum + (p.type === type ? p.value : 0), 0); }

  private reward(kind: LootSource, seed: number): string {
    const gain = rules.rewards[kind];
    const extra = this.perk('reward-share');
    const scale = difficulty[this.difficulty].rewards * (1 + extra);
    const materials = Math.round(gain.materials * scale), dust = Math.round(gain.dust * scale);
    // An even mix of the map's two materials. The odd one alternates.
    const [first, second] = getMap(this.config.map).materials;
    const half = this.cleared % 2 ? Math.floor(materials / 2) : Math.ceil(materials / 2);
    this.loot.materials[first] = (this.loot.materials[first] ?? 0) + half;
    this.loot.materials[second] = (this.loot.materials[second] ?? 0) + materials - half;
    this.loot.dust += dust;
    this.loot.cores += gain.cores;
    this.loot.xp += this.xpFor(kind);
    const drops = rollDrops(new Rng(seed ^ 0x6c6f6f74), kind, this.bumpChance, this.perk('drop-chance'));
    this.loot.gear.push(...drops.gear);
    this.loot.potions.push(...drops.potions);
    const found = [...drops.gear.map((g) => getItem(g.item).name), ...drops.potions.map((p) => getPotion(p.potion).name)];
    return [`+${materials} materials`, `+${dust} dust`, gain.cores && `+${gain.cores} boss core`, ...found].filter((t) => !!t).join(', ');
  }

  /** Adds one fight to the recap's totals. */
  private count(fight: Fight) {
    const { tally } = this;
    const add = (to: Record<string, number>, key: string, n: number) => { if (n > 0) to[key] = (to[key] ?? 0) + n; };
    for (const e of fight.events) {
      if (e.type === 'hit') {
        const target = fight.units[e.target], source = e.source === null ? null : fight.units[e.source];
        const amount = e.hpLost + e.absorbed;
        if (target === fight.wizard) add(tally.taken, source ? source.name : e.by, amount);
        else if (target.kind === 'enemy' && source) add(tally.damage, source === fight.wizard ? sourceName(e) : source.name, amount);
      } else if (e.type === 'heal') add(tally.healing, e.by, e.amount);
      else if (e.type === 'cast') tally.mana += getSpell(e.spell).mana;
    }
  }

  private completeRoom(kind: RoomLog['kind'], hpBefore: number, seconds: number, note: string) {
    this.cleared++;
    this.room = null;
    this.log.push({ room: this.cleared, kind, hpBefore, hpAfter: this.carry.hp, seconds, note });
    const { stats } = this.loadout;
    this.carry.mana = Math.min(stats.maxMana, this.carry.mana + ((stats.maxMana * stats.manaRecovery) / 100) * (1 + this.modifier('recovery')));
    if (this.cleared % this.roomsPerStretch !== 0) { this.phase = 'doors'; return; }
    this.phase = 'gate';
    if (this.atBoss) {
      // A breather, or nobody would ever see iteration 2.
      this.carry.hp = Math.min(stats.maxHp, this.carry.hp + stats.maxHp * rules.bossHealShare * (stats.healing / 100) * (1 + this.modifier('healing')));
      const fresh = modifiers.filter((m) => !this.modifiers.includes(m));
      this.nextModifier = this.rng.pick(fresh.length ? fresh : modifiers);
    }
    this.stretch = this.planStretch();
    // A boss contract keeps every earlier gate shut.
    if (this.contract && !(this.atBoss && this.bossesBeaten >= this.contract)) {
      if (this.nextModifier) { this.modifiers.push(this.nextModifier); this.nextModifier = null; }
      this.phase = 'doors';
    }
  }

  // --- Planning a stretch ----------------------------------------------------

  private planStretch(): Door[][] {
    const { rng, roomsPerStretch } = this;
    const bossStretch = (this.cleared % this.totalRooms) + roomsPerStretch >= this.totalRooms;
    const free = roomsPerStretch - (bossStretch ? 1 : 0);
    // In these rooms every door is a fight, so no route can dodge them all.
    const forced = new Set<number>();
    while (forced.size < Math.min(free, rules.minimumFightsPerRoute)) forced.add(Math.floor(rng.next() * free));
    const rooms = Array.from({ length: free }, (_, i) => {
      const [least, most] = rules.doorsPerRoom;
      const count = least + Math.floor(rng.next() * (most - least + 1));
      return Array.from({ length: count }, () => this.planDoor(forced.has(i)));
    });
    if (bossStretch) rooms.push([{ ...this.planDoor(true), kind: 'boss', hidden: false, layout: this.bossLayout() }]);
    return rooms;
  }

  private bossLayout() { return pickLayout(this.rng, this.config.map, 'boss').id; }

  private planDoor(mustFight: boolean): Door {
    const { rng } = this;
    const shares = (Object.entries(rules.doorShares) as [DoorKind, number][]).filter(([kind]) => !mustFight || isFight(kind));
    let roll = rng.next() * shares.reduce((sum, [, n]) => sum + n, 0);
    const kind = (shares.find(([, n]) => (roll -= n) < 0) ?? shares[0])[0];
    return {
      kind, hidden: rng.chance(this.config.hiddenShare ?? rules.hiddenShare), layout: pickLayout(rng, this.config.map).id,
      seed: Math.floor(rng.next() * 2 ** 32), mimic: rng.chance(rules.mimicChance), boon: rng.pick(allBoons).id,
    };
  }
}

/** Hazards to show on a scouted door. */
export function hazards(door: Door): string[] {
  if (!isFight(door.kind)) return [];
  const tiles = layouts.find((l) => l.id === door.layout)!.tiles.join('');
  return ['#', '^', 'O', '~', '*'].filter((t) => tiles.includes(t));
}

export const contractBonus = (contract: number, bonus = lootRules.contracts.bonus, beyond = lootRules.contracts.perIterationBeyond) =>
  (contract < bonus.length ? bonus[contract] : bonus[bonus.length - 1] + beyond * (contract - bonus.length + 1));

const LABELS: Record<string, string> = { basic: 'Basic attacks', collision: 'Pushes', thorns: 'Thornmail', 'storm-strike': 'Storm set' };
const spellNames = new Map(spells.map((s) => [s.id, s.name]));
const sourceName = (e: FightEvent & { type: 'hit' }) => spellNames.get(e.by) ?? LABELS[e.by] ?? e.by;
