import { boons as allBoons, layouts, tuning } from './content';
import { Fight, finish, pickLayout, summarise, type Carry } from './fight';
import { buildLoadout, type Kit } from './loadout';
import { Rng } from './rng';
import type { BoonDef, RoomKind } from './types';

export type DoorKind = 'combat' | 'elite' | 'treasure' | 'heal' | 'spring' | 'shrine' | 'boss';
export interface Door {
  kind: DoorKind;
  /** Shown as "?" on the map and the door. */
  hidden: boolean;
  /** Decided in advance, so scouting and saves agree. */
  layout: string; seed: number; mimic: boolean; boon: string;
}
export interface Loot { materials: number; dust: number; cores: number }
export interface RunConfig { seed: number; kit: Kit; map: string }
/** The only choices a player makes. A seed, a kit and these replay a whole run. */
export type Choice = { door: number } | 'push' | 'extract';
export interface RoomLog { room: number; kind: DoorKind | 'mimic'; hpBefore: number; hpAfter: number; seconds: number; note: string }

const { run: rules, difficulty } = tuning;
const isFight = (kind: DoorKind) => kind === 'combat' || kind === 'elite' || kind === 'boss';

/** One trip into a map, from the first door to extraction or death. Knows nothing about the screen. */
export class Run {
  readonly roomsPerStretch = difficulty.easy.roomsPerStretch;
  readonly totalRooms = this.roomsPerStretch * rules.stretchesPerIteration;
  readonly choices: Choice[] = [];
  readonly log: RoomLog[] = [];
  readonly boons: BoonDef[] = [];
  readonly loot: Loot = { materials: 0, dust: 0, cores: 0 };
  phase: 'doors' | 'fight' | 'gate' | 'extracted' | 'dead' = 'doors';
  /** Doors for every room of the current stretch, or of the next one while at a gate. */
  stretch: Door[][];
  /** Rooms cleared so far. */
  cleared = 0;
  fight: Fight | null = null;
  killedBy: string | null = null;
  carry: Carry;
  private readonly rng: Rng;
  private room: Door | null = null;

  constructor(readonly config: RunConfig) {
    this.rng = new Rng(config.seed);
    const loadout = buildLoadout(config.kit);
    this.carry = { hp: loadout.stats.maxHp, mana: loadout.stats.maxMana, charges: loadout.potions.map((p) => p.charges), summons: [] };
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
  get nextIsBoss() { return this.cleared === this.totalRooms - 1; }
  get atBoss() { return this.cleared === this.totalRooms; }

  choose(choice: Choice) {
    if (choice === 'push' || choice === 'extract') {
      if (this.phase !== 'gate' || (choice === 'push' && this.atBoss)) throw new Error(`Can't ${choice} now`);
      this.choices.push(choice);
      this.phase = choice === 'push' ? 'doors' : 'extracted';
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
      this.fight = new Fight({ seed: door.seed, kit: this.config.kit, room: { kind, layout: door.layout }, carry: this.carry, boons: this.boons });
      this.phase = 'fight';
      return;
    }
    const before = this.carry.hp;
    const { stats } = this.loadout;
    let note = '';
    switch (door.kind) {
      case 'heal': {
        this.carry.hp = Math.min(stats.maxHp, before + stats.maxHp * rules.healShare * (stats.healing / 100));
        note = `Restored ${Math.round(this.carry.hp - before)} HP`;
        break;
      }
      case 'spring': this.carry.mana = stats.maxMana; note = 'Mana refilled'; break;
      case 'shrine': {
        const boon = allBoons.find((b) => b.id === door.boon)!;
        this.boons.push(boon);
        const after = this.loadout.stats;
        this.carry.hp = Math.min(this.carry.hp, after.maxHp);
        this.carry.mana = Math.min(this.carry.mana, after.maxMana);
        note = `${boon.name}: ${boon.text}`;
        break;
      }
      default: note = this.reward('treasure');
    }
    this.completeRoom(door.kind, before, 0, note);
  }

  /** Runs any unfinished fight to its end, then moves on. The screen calls this once its fight is over. */
  finishFight() {
    const { fight, room } = this;
    if (this.phase !== 'fight' || !fight || !room) return;
    finish(fight);
    const result = summarise(fight);
    const kind = room.kind === 'treasure' ? 'mimic' : room.kind;
    this.carry = fight.carry();
    this.fight = null;
    if (!result.won) {
      this.phase = 'dead';
      this.killedBy = result.killedBy;
      this.log.push({ room: this.cleared + 1, kind, hpBefore: result.startHp, hpAfter: 0, seconds: result.seconds, note: `Killed by ${result.killedBy}` });
      return;
    }
    this.completeRoom(kind, result.startHp, result.seconds, this.reward(kind));
  }

  private reward(kind: keyof typeof rules.rewards | DoorKind): string {
    const gain = rules.rewards[kind as keyof typeof rules.rewards];
    this.loot.materials += gain.materials;
    this.loot.dust += gain.dust;
    this.loot.cores += gain.cores;
    return `+${gain.materials} materials, +${gain.dust} dust${gain.cores ? `, +${gain.cores} boss core` : ''}`;
  }

  private completeRoom(kind: RoomLog['kind'], hpBefore: number, seconds: number, note: string) {
    this.cleared++;
    this.room = null;
    this.log.push({ room: this.cleared, kind, hpBefore, hpAfter: this.carry.hp, seconds, note });
    const { stats } = this.loadout;
    this.carry.mana = Math.min(stats.maxMana, this.carry.mana + (stats.maxMana * stats.manaRecovery) / 100);
    if (this.cleared % this.roomsPerStretch !== 0) { this.phase = 'doors'; return; }
    this.phase = 'gate';
    if (!this.atBoss) this.stretch = this.planStretch();
  }

  // --- Planning a stretch ----------------------------------------------------

  private planStretch(): Door[][] {
    const { rng, roomsPerStretch } = this;
    const bossStretch = this.cleared + roomsPerStretch >= this.totalRooms;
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
      kind, hidden: rng.chance(rules.hiddenShare), layout: pickLayout(rng, this.config.map).id,
      seed: Math.floor(rng.next() * 2 ** 32), mimic: rng.chance(rules.mimicChance), boon: rng.pick(allBoons).id,
    };
  }
}

/** Hazards to show on a scouted door. */
export function hazards(door: Door): string[] {
  if (!isFight(door.kind)) return [];
  const tiles = layouts.find((l) => l.id === door.layout)!.tiles.join('');
  return ['#', '^', 'O', '~'].filter((t) => tiles.includes(t));
}
