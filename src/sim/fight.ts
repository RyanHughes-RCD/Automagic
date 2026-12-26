import { getEnemy, getLayout, getSummon, layouts, TICK_MS, tuning, type Difficulty } from './content';
import { resolveDamage } from './damage';
import { add, directionTo, distance, firstStep, same } from './grid';
import { buildLoadout, type Kit, type Loadout } from './loadout';
import { minionAct } from './minions';
import { checkHealthPotions, createBelt, drinkAtStart, type BeltSlot } from './potions';
import { Rng } from './rng';
import { spikes, Terrain } from './terrain';
import type { BoonDef, EnemyDef, FightEvent, FormationDef, LayoutDef, ModifierDef, NewEvent, Perk, RoomKind, SummonDef, Unit, Vec } from './types';
import { actWizard } from './wizard';

/** What the wizard brings from the last room. */
export interface Carry {
  hp: number; mana: number; charges: number[]; shield: number; undyingUsed: boolean;
  summons: { defId: string; hp: number; raisedFrom: string | null }[];
}
export interface FightConfig {
  seed: number;
  kit: Kit;
  /** Share of Max HP at the start, for test fights. A run uses `carry` instead. */
  startHpShare?: number;
  /** Defaults to an ordinary fight in the open clearing. */
  room?: { kind: RoomKind; layout: string };
  difficulty?: Difficulty;
  /** 1 for the first trip through a map. */
  iteration?: number;
  carry?: Carry;
  boons?: BoonDef[];
  modifiers?: ModifierDef[];
  /** A practice fight against copies of one enemy. */
  yard?: { enemy: string; count: number };
  /** Damage earned earlier in the run: 0.05 is +5%. */
  runDamage?: number;
}

/** Seeded choice of layout. Weights keep about one room in four open. */
export function pickLayout(rng: Rng, map: string, kind: LayoutDef['kind'] = 'room'): LayoutDef {
  const pool = layouts.filter((l) => l.kind === kind && l.maps.includes(map));
  let roll = rng.next() * pool.reduce((sum, l) => sum + l.weight, 0);
  return pool.find((l) => (roll -= l.weight) < 0) ?? pool[0];
}

/** Takes enemies from the front of a formation while the budget lasts. Later entries are for harder rooms. */
export function spend(formation: FormationDef['enemies'], budget: number): FormationDef['enemies'] {
  let left = budget;
  return formation.filter(([id]) => {
    const { cost } = getEnemy(id);
    if (cost > left) return false;
    left -= cost;
    return true;
  });
}

export type HitKind = 'attack' | 'spell' | 'dot' | 'collision' | 'hazard' | 'thorns';
interface HitOptions { kind?: HitKind; canCrit?: boolean; ignoresShield?: boolean; ignoresArmour?: boolean }

/** One fight. Knows nothing about the screen: call `tick()` until `outcome` is set. */
export class Fight {
  readonly rng: Rng;
  readonly loadout: Loadout;
  readonly wizard: Unit;
  readonly units: Unit[] = [];
  readonly belt: BeltSlot[];
  readonly events: FightEvent[] = [];
  readonly formation: string;
  readonly startHp: number;
  readonly terrain: Terrain;
  readonly tough: boolean;
  /** Poisoned ground. `mine` clouds hurt enemies, and the rest hurt the wizard's side. */
  poisonTiles: { at: Vec; until: number; damagePerSecond: number; mine: boolean }[] = [];
  healthPotionReadyAt = 0;
  mana: number;
  /** Milliseconds since the fight began. */
  now = 0;
  outcome: 'win' | 'loss' | null = null;

  // Counters that perks read. All of them start fresh each room, except `undyingUsed`.
  undyingUsed: boolean;
  bonusArmour = 0;
  bonusHaste = 0;
  killDamage = 0;
  potionDamage = 0;
  summonRage = 0;
  spellsCast = 0;
  attacksMade = 0;
  kills = 0;
  castBonus = 0;
  manaSpent = 0;
  freeSummonUsed = false;
  nextCrit = false;
  hitsTaken = 0;
  rescued = false;
  blockUntil = 0;
  stoneformUntil = 0;
  furyUntil: Record<string, number> = {};
  lastFallen: { enemy: string; maxHp: number; damage: number } | null = null;
  private ghostReadyAt = 0;

  constructor(readonly config: FightConfig) {
    this.rng = new Rng(config.seed);
    this.loadout = buildLoadout(config.kit, config.boons);
    this.belt = createBelt(config.kit.potions);
    const { stats, weapon } = this.loadout;
    const { carry } = config;
    this.mana = Math.min(stats.maxMana, carry?.mana ?? stats.maxMana);
    this.undyingUsed = carry?.undyingUsed ?? false;
    carry?.charges.forEach((charges, i) => { if (this.belt[i]) this.belt[i].charges = charges; });

    const room = config.room ?? { kind: 'combat' as const, layout: 'open-clearing' };
    this.tough = room.kind === 'elite' || room.kind === 'boss';
    const layout = getLayout(room.layout);
    // Test fights use Thornlings alone.
    const formation = this.rng.pick(config.room ? layout.formations : layout.formations.slice(0, 3));
    const mirrored = this.rng.chance(0.5);
    const place = (x: number, y: number): Vec => ({ x: mirrored ? tuning.arena.width - 1 - x : x, y });
    this.formation = formation.id + (mirrored ? ' (mirrored)' : '');
    this.terrain = new Terrain(mirrored ? layout.tiles.map((row) => [...row].reverse().join('')) : layout.tiles);

    this.wizard = this.addUnit({
      kind: 'wizard', defId: 'wizard', name: 'Wizard', art: 'wizard', pos: place(...layout.wizard),
      hp: stats.maxHp, armour: stats.armour, damage: 0, range: weapon.range ?? 1, attackSeconds: tuning.wizard.attackSeconds,
      stepSeconds: this.perk('step-seconds')?.value ?? tuning.wizard.stepSeconds, facing: { x: 0, y: -1 },
    });
    this.wizard.hp = carry ? Math.min(stats.maxHp, carry.hp) : stats.maxHp * (config.startHpShare ?? 1);
    this.startHp = this.wizard.hp;
    this.wizard.shield = carry?.shield ?? 0;
    for (const s of carry?.summons ?? []) {
      const at = this.freeTileNear(this.wizard.pos);
      if (!at) continue;
      const unit = s.raisedFrom ? this.addRaised(s.raisedFrom, s.hp, at) : this.addSummon(getSummon(s.defId), at);
      unit.hp = Math.min(unit.maxHp, s.hp);
    }
    if (config.yard) {
      const spots = [place(3, 3), place(1, 2), place(5, 2)];
      for (let i = 0; i < config.yard.count; i++) this.addEnemy(getEnemy(config.yard.enemy), spots[i]);
    } else this.placeEnemies(room.kind, formation, place);
    const shield = this.value('room-shield') + this.value('room-shield-share') * stats.maxHp;
    if (shield) this.addShield(this.wizard, shield);
    drinkAtStart(this);
  }

  // --- Setup -------------------------------------------------------------

  private placeEnemies(kind: RoomKind, formation: FormationDef, place: (x: number, y: number) => Vec) {
    const put = ([id, x, y]: FormationDef['enemies'][number], elite = false) => {
      const def = getEnemy(id);
      const at = place(x, y);
      // A mirrored 2x2 unit still needs its top left corner.
      if (def.size === 2 && at.x !== x) at.x -= 1;
      this.addEnemy(def, at, elite);
    };
    const { roomBudget } = tuning.difficulty[this.config.difficulty ?? 'easy'];
    if (kind === 'boss') formation.enemies.forEach((e) => put(e));
    else if (kind === 'mimic') put(['mimic', 3, 1]);
    else if (kind === 'elite') {
      const [champion, ...rest] = formation.enemies;
      put(champion, true);
      spend(rest, roomBudget * tuning.elite.escortBudgetShare).forEach((e) => put(e));
    } else spend(formation.enemies, roomBudget).forEach((e) => put(e));
  }

  private addUnit(u: {
    kind: Unit['kind']; defId: string; name: string; art: string; pos: Vec; hp: number; armour: number; size?: number;
    damage: number; range: number; attackSeconds: number; stepSeconds: number; facing: Vec;
  }): Unit {
    const unit: Unit = {
      id: this.units.length, kind: u.kind, defId: u.defId, name: u.name, art: u.art,
      pos: u.pos, from: u.pos, stepStart: this.now, stepEnd: this.now, facing: u.facing,
      hp: u.hp, maxHp: u.hp, shield: 0, armour: u.armour, damage: u.damage, range: u.range, size: u.size ?? 1,
      attackMs: u.attackSeconds * 1000, stepMs: u.stepSeconds * 1000,
      nextAttack: this.now, nextStep: this.now, stunnedUntil: 0, stunImmuneUntil: 0, frozenUntil: 0, rootedUntil: 0, alive: true,
      elite: false, boss: false, behaviour: null, attacksMade: 0, poison: null, burn: null, slow: null, slowedHits: 0,
      windup: null, buried: false, retreatedAt: -1, calledHelp: false, spikedIn: -1, expires: null, raisedFrom: null,
    };
    this.units.push(unit);
    return unit;
  }

  /** Difficulty and iteration, for enemy HP and damage. */
  get threat() {
    const base = tuning.difficulty[this.config.difficulty ?? 'easy'];
    const depth = (this.config.iteration ?? 1) - 1;
    return { hp: base.hp * tuning.iteration.hp ** depth, damage: base.damage * tuning.iteration.damage ** depth };
  }

  addEnemy(def: EnemyDef, pos: Vec, elite = false): Unit {
    const { threat } = this;
    const extra = elite ? tuning.elite : { hp: 1, damage: 1 };
    const unit = this.addUnit({
      ...def, kind: 'enemy', defId: def.id, pos, hp: def.hp * threat.hp * extra.hp,
      damage: def.damage * threat.damage * extra.damage, facing: { x: 0, y: 1 },
    });
    unit.elite = elite;
    unit.boss = !!def.behaviour.boss;
    unit.buried = !!def.behaviour.burrows;
    unit.behaviour = def.behaviour;
    if (elite) unit.name = `Elite ${def.name}`;
    unit.armour += this.modifier('enemy-armour');
    unit.attackMs /= 1 + this.modifier('enemy-haste');
    unit.shield = unit.maxHp * this.modifier('enemy-shield');
    return unit;
  }

  addSummon(def: SummonDef, pos: Vec, seconds?: number): Unit {
    const share = this.loadout.stats.summonPower / 100;
    const unit = this.addUnit({
      ...def, kind: 'summon', defId: def.id, pos, hp: def.hp * share * (1 + this.value('summon-hp')),
      damage: this.power * def.powerShare * share, facing: { x: 0, y: -1 },
    });
    if (seconds) unit.expires = this.now + seconds * 1000;
    return unit;
  }

  /** A fallen enemy that now fights for the wizard. */
  addRaised(enemy: string, hp: number, pos: Vec): Unit {
    const def = getEnemy(enemy);
    const unit = this.addUnit({ ...def, kind: 'summon', defId: 'raised', name: `Raised ${def.name}`, pos, hp, damage: def.damage * this.threat.damage, facing: { x: 0, y: -1 } });
    unit.raisedFrom = enemy;
    return unit;
  }

  // --- Perks ---------------------------------------------------------------

  perk(type: string): Perk | undefined { return this.loadout.perks.find((p) => p.type === type); }
  /** Total of a perk from every source, or 0. */
  value(type: string): number { return this.loadout.perks.reduce((sum, p) => (p.type === type ? sum + p.value : sum), 0); }

  /** Total of a run modifier's rule, or 0. */
  modifier(type: string): number {
    return (this.config.modifiers ?? []).reduce((sum, m) => sum + m.perks.reduce((n, p) => (p.type === type ? n + p.value : n), 0), 0);
  }

  get power(): number {
    let { power } = this.loadout.stats;
    for (const p of this.loadout.perks) if (p.type === 'power-per-armour') power += p.value * Math.floor(this.armourOf(this.wizard) / p.every!);
    return power;
  }

  armourOf(unit: Unit): number {
    if (unit !== this.wizard) return unit.behaviour?.armourFallsWithHp ? (unit.armour * unit.hp) / unit.maxHp : unit.armour;
    const still = this.perk('still-armour');
    const standing = still && this.now - unit.stepEnd >= still.seconds! * 1000 ? still.value : 0;
    return unit.armour + this.bonusArmour + standing + this.value('armour-per-summon') * this.summonsAlive().length;
  }

  // --- Questions about the arena -----------------------------------------

  enemies(): Unit[] { return this.units.filter((u) => u.alive && u.kind === 'enemy'); }
  summonsAlive(defId?: string): Unit[] {
    return this.units.filter((u) => u.alive && u.kind === 'summon' && (!defId || u.defId === defId));
  }
  tilesOf(unit: Unit, at = unit.pos): Vec[] {
    if (unit.size === 1) return [at];
    return [at, { x: at.x + 1, y: at.y }, { x: at.x, y: at.y + 1 }, { x: at.x + 1, y: at.y + 1 }];
  }
  /** Steps from a tile to the closest tile of a unit. */
  gap(from: Vec, unit: Unit): number {
    return unit.size === 1 ? distance(from, unit.pos) : Math.min(...this.tilesOf(unit).map((t) => distance(from, t)));
  }
  isOccupied(v: Vec, except?: Unit): boolean {
    return this.units.some((u) => u.alive && u !== except && !u.buried && (u.size === 1 ? same(u.pos, v) : this.tilesOf(u).some((t) => same(t, v))));
  }
  isFree(v: Vec): boolean { return this.terrain.walkable(v) && !this.isOccupied(v); }
  /** Whether a whole unit fits on a tile. */
  fits(unit: Unit, at: Vec, crowded = false): boolean {
    return this.tilesOf(unit, at).every((t) => this.terrain.walkable(t) && (crowded || !this.isOccupied(t, unit)));
  }
  canHit(from: Vec, target: Unit, range: number): boolean {
    return this.tilesOf(target).some((t) => {
      const d = distance(from, t);
      return d <= range && (d <= 1 || this.terrain.clearShot(from, t));
    });
  }
  /** Same, for an attacker that may be bigger than one tile. */
  inReach(unit: Unit, target: Unit, at = unit.pos) { return this.tilesOf(unit, at).some((t) => this.canHit(t, target, unit.range)); }

  /** Closest free tile around a point. Prefers tiles nearer to `lean`. */
  freeTileNear(from: Vec, lean?: Vec): Vec | null {
    let ring: Vec[] = [from];
    const seen = new Set([`${from.x},${from.y}`]);
    while (ring.length) {
      const next: Vec[] = [];
      for (const at of ring) for (const to of this.terrain.neighbours(at)) {
        const key = `${to.x},${to.y}`;
        if (!seen.has(key)) { seen.add(key); next.push(to); }
      }
      const free = next.filter((v) => this.isFree(v));
      if (free.length) return lean ? free.reduce((a, b) => (distance(b, lean) < distance(a, lean) ? b : a)) : free[0];
      ring = next;
    }
    return null;
  }
  opponentsOf(unit: Unit): Unit[] {
    return this.units.filter((u) => u.alive && !this.isBuried(u) && (u.kind === 'enemy') !== (unit.kind === 'enemy'));
  }
  /** Tunnellers can't be touched until they surface. */
  isBuried(unit: Unit) { return unit.buried; }
  /** The ground opens beside the wizard. */
  private surface(unit: Unit) {
    const at = this.freeTileNear(this.wizard.pos);
    unit.buried = false;
    if (at) { unit.pos = at; unit.from = at; }
    unit.facing = directionTo(unit.pos, this.wizard.pos);
    this.emit({ type: 'surface', unit: unit.id });
  }
  /** Nearest by steps. Ties go to the oldest unit, so the wizard comes first. */
  nearest(from: Vec, list: Unit[]): Unit | undefined {
    let best: Unit | undefined;
    for (const u of list) if (!best || this.gap(from, u) < this.gap(from, best)) best = u;
    return best;
  }

  // --- Moving and attacking ------------------------------------------------

  emit(event: NewEvent) { this.events.push({ t: this.now, ...event } as FightEvent); }

  /** Carries leftover time into the next action, so 0.35 s averages out exactly on 0.1 s ticks. */
  private readyAfter(readyAt: number, duration: number) {
    return (readyAt > this.now - TICK_MS ? readyAt : this.now) + duration;
  }
  isStunned(unit: Unit) { return unit.stunnedUntil > this.now; }
  isSlowed(unit: Unit) { return !!unit.slow && unit.slow.until > this.now; }
  private slowFactor(unit: Unit) { return this.isSlowed(unit) ? 1 / (1 - unit.slow!.percent / 100) : 1; }
  /** False during a step, when a unit can't act at all. */
  canStep(unit: Unit) { return unit.nextStep <= this.now; }
  canAttack(unit: Unit) { return unit.nextAttack <= this.now; }
  /** Ready to attack for a while, but never in reach. Stops units pacing around each other forever. */
  outOfPatience(unit: Unit) { return this.now - unit.nextAttack > tuning.patienceSeconds * 1000; }

  private attackTime(unit: Unit) {
    let ms = unit.attackMs * this.slowFactor(unit);
    if (unit === this.wizard) ms /= 1 + Math.min(tuning.wizard.hasteCap, this.loadout.stats.haste + this.bonusHaste) / 100;
    if (unit.kind === 'summon' && (this.furyUntil[unit.defId] ?? 0) > this.now) ms /= 2;
    if (unit.kind === 'summon') ms /= 1 + this.value('summon-haste');
    return ms;
  }
  spendAttack(unit: Unit) { unit.nextAttack = this.readyAfter(unit.nextAttack, this.attackTime(unit)); }

  step(unit: Unit, to: Vec): boolean {
    if (unit.rootedUntil > this.now) return false;
    unit.facing = directionTo(unit.pos, to);
    unit.from = unit.pos;
    unit.pos = to;
    unit.stepStart = this.now;
    const bramble = this.terrain.at(to) === '~' ? tuning.terrain.brambleStepMultiplier : 1;
    unit.nextStep = this.readyAfter(unit.nextStep, unit.stepMs * bramble * this.slowFactor(unit));
    unit.stepEnd = unit.nextStep;
    this.emit({ type: 'step', unit: unit.id, to });
    return true;
  }

  /** Moves several tiles at once, faster than walking. */
  leap(unit: Unit, to: Vec) {
    unit.from = unit.pos;
    unit.pos = to;
    unit.stepStart = this.now;
    unit.stepEnd = this.now + 200;
    unit.nextStep = Math.max(unit.nextStep, unit.stepEnd);
    this.emit({ type: 'step', unit: unit.id, to });
  }

  /** Steps along the shortest route until the target is in range. Returns false if the way is blocked. */
  stepToward(unit: Unit, target: Unit, avoidsSpikes = false): boolean {
    const inRange = (v: Vec) => this.inReach(unit, target, v);
    const { state } = spikes(this.now);
    const safe = (v: Vec) => this.terrain.at(v) !== '^' || (!avoidsSpikes && state === 'down');
    // Best route first. The last one queues up behind a crowd.
    const to = firstStep(unit.pos, inRange, (v) => this.fits(unit, v) && safe(v))
      ?? firstStep(unit.pos, inRange, (v) => this.fits(unit, v, true) && safe(v));
    return !!to && this.fits(unit, to) && this.step(unit, to);
  }

  basicAttack(unit: Unit, target: Unit) {
    unit.facing = directionTo(unit.pos, target.pos);
    this.spendAttack(unit);
    unit.attacksMade++;
    this.emit({ type: 'attack', unit: unit.id, target: target.id });
    if (unit !== this.wizard) { this.hit(unit, target, unit.damage, 'basic'); this.shotThrough(unit.pos, target.pos); return; }

    const damage = this.power * tuning.wizard.basicAttackPower * (1 + this.value('basic-damage'));
    const dealt = this.hit(unit, target, damage, 'basic');
    if (this.value('attack-leech')) this.heal(dealt * this.value('attack-leech'), 'Blood Frenzy');
    this.shotThrough(unit.pos, target.pos);
    this.gainMana(tuning.wizard.manaPerBasicHit + this.value('mana-per-hit'));
    const splash = this.value('melee-splash');
    if (splash && unit.range === 1) {
      const other = this.enemies().find((e) => e !== target && this.gap(unit.pos, e) === 1);
      if (other) this.hit(unit, other, damage * splash, 'basic');
    }
    this.attacksMade++;
    const regular = this.perk('heal-per-attacks');
    if (regular && this.attacksMade % regular.every! === 0) this.heal(regular.value, 'perk');
    this.bonusHaste = this.loadout.perks.reduce((sum, p) => (p.type === 'haste-per-attack' ? sum + Math.min(p.max!, p.value * this.attacksMade) : sum), 0);
    this.afterAction();
  }

  /** Shots set off every unstable crystal they cross. */
  shotThrough(from: Vec, to: Vec) { for (const at of this.terrain.crossed(from, to, '*')) this.shatter(at); }
  /** An unstable crystal explodes, along with any others it reaches. */
  shatter(at: Vec) {
    if (this.outcome || this.terrain.at(at) !== '*') return;
    this.terrain.clear(at);
    this.emit({ type: 'blast', at });
    const near = (v: Vec) => Math.abs(v.x - at.x) <= 1 && Math.abs(v.y - at.y) <= 1;
    for (const unit of [...this.units]) {
      if (unit.alive && !unit.buried && this.tilesOf(unit).some(near)) this.hit(null, unit, tuning.terrain.crystalDamage, 'Unstable crystal', { kind: 'hazard' });
    }
    for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) this.shatter(add(at, { x, y }));
  }
  /** Area attacks set off crystals too. */
  shatterWithin(at: Vec, reaches: (v: Vec) => boolean) {
    for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) { const v = add(at, { x, y }); if (reaches(v)) this.shatter(v); }
  }

  /** Runs after every wizard attack or spell. */
  afterAction() {
    const strike = this.perk('storm-strike');
    if (!strike || this.outcome || (this.attacksMade + this.spellsCast) % strike.every! !== 0) return;
    const foes = this.enemies();
    if (foes.length) this.hit(this.wizard, this.rng.pick(foes), this.power * strike.value, 'storm-strike', { kind: 'spell' });
  }

  gainMana(amount: number) { this.mana = Math.min(this.loadout.stats.maxMana, this.mana + amount); }

  // --- Damage --------------------------------------------------------------

  /** Everything that raises the damage of one of the wizard's hits. Bonuses add up. */
  private wizardBonus(target: Unit, by: string, kind: HitKind, crit: boolean): number {
    const missing = 1 - this.wizard.hp / this.wizard.maxHp;
    let bonus = this.value('damage') + (this.config.runDamage ?? 0) + this.killDamage + this.potionDamage + this.value('damage-per-missing-hp') * missing;
    if (target.burn) bonus += this.value('damage-to-burning');
    if (this.isSlowed(target) || target.frozenUntil > this.now) bonus += this.value('damage-to-slowed');
    if (target.elite || target.boss) bonus += this.value('damage-to-tough');
    if (this.value('damage-to-lone') && this.enemies().length === 1) bonus += this.value('damage-to-lone');
    const opening = this.perk('opening-damage');
    if (opening && this.now <= opening.seconds! * 1000) bonus += opening.value;
    if (kind === 'spell') bonus += this.castBonus;
    if (by === 'basic' && this.value('dry-attack-damage') && !this.anySpellAffordable()) bonus += this.value('dry-attack-damage');
    if (!crit) bonus -= this.perk('gambler')?.penalty ?? 0;
    return 1 + bonus;
  }

  spellCost(spell: { mana: number; role: string }): number {
    if (this.spellsCast === 0 && this.value('first-spell-free')) return 0;
    if (spell.role === 'summon' && !this.freeSummonUsed && this.value('first-summon-free')) return 0;
    return spell.mana * (1 + this.value('spell-cost'));
  }
  anySpellAffordable() { return this.loadout.spells.some((s) => this.spellCost(s) <= this.mana); }

  /** Returns the damage dealt to shield and HP together. */
  hit(source: Unit | null, target: Unit, base: number, by: string, options: HitOptions = {}): number {
    if (!target.alive || this.outcome) return 0;
    const { wizard } = this;
    const kind = options.kind ?? 'attack';
    const mine = source === wizard;
    const ranged = kind === 'attack' && !!source && source.range > 1;
    if (target === wizard && ranged && this.value('dodge-ranged') && this.rng.chance(this.value('dodge-ranged'))) {
      this.emit({ type: 'proc', unit: wizard.id, text: 'Dodge!' });
      return 0;
    }
    // Only the wizard's own attacks and spells can be critical.
    let crit = false;
    if (mine && options.canCrit !== false && (kind === 'attack' || kind === 'spell')) {
      crit = this.nextCrit || this.rng.chance(this.loadout.stats.critChance / 100);
      this.nextCrit = false;
    }
    let bonus = 1;
    if (mine) bonus = this.wizardBonus(target, by, kind, crit);
    else if (source?.kind === 'summon') bonus = 1 + this.value('summon-damage') + this.summonRage + (this.config.runDamage ?? 0);
    else if (source?.kind === 'enemy') bonus = this.stalemateMultiplier();
    if (target === wizard) bonus *= this.wizardDefence(source, base * bonus, by, kind);

    const { absorbed, hpLost: raw } = resolveDamage({
      base, critMultiplier: crit ? this.perk('gambler')?.value ?? tuning.wizard.critMultiplier : 1, bonusMultiplier: bonus,
      armour: options.ignoresArmour ? 0 : this.armourOf(target), shield: options.ignoresShield ? 0 : target.shield, hp: target.hp,
    });
    let hpLost = raw;
    target.shield -= absorbed;
    if (target === wizard) {
      const veiled = Math.min(this.mana, hpLost * this.value('mana-veil'));
      this.mana -= veiled;
      hpLost -= veiled;
      if (hpLost >= target.hp && this.value('undying') && !this.undyingUsed) {
        this.undyingUsed = true;
        hpLost = Math.max(0, target.hp - 1);
        this.emit({ type: 'proc', unit: wizard.id, text: 'Undying!' });
      }
    }
    target.hp -= hpLost;
    this.emit({ type: 'hit', source: source?.id ?? null, target: target.id, by, hpLost, absorbed, crit });
    const dealt = absorbed + hpLost;

    if (target === wizard) this.afterWizardHit(source, dealt, by, kind);
    else if (target.hp <= 0) this.kill(target, mine ? by : source?.name ?? by, mine || kind === 'hazard' || (source?.kind === 'summon' && this.value('soul-tether') > 0));
    else if (mine) this.afterHit(target);
    if (mine && this.value('vampiric')) this.heal(dealt * this.value('vampiric'), 'vampiric');
    if (target.alive && target.behaviour?.callsAtHalf && !target.calledHelp && target.hp <= target.maxHp / 2) this.callHelp(target);
    return dealt;
  }

  /** Multiplier for a hit on the wizard. Also hands a share of it to a summon. */
  private wizardDefence(source: Unit | null, amount: number, by: string, kind: HitKind): number {
    if (this.blockUntil > this.now) return 0;
    let share = 1;
    if (kind === 'attack') {
      if (this.hitsTaken === 0) share *= 1 - this.value('first-hit-reduced');
      this.hitsTaken++;
    }
    if (this.stoneformUntil > this.now) share *= 0.5;
    const steady = this.perk('steadfast');
    if (steady && this.wizard.hp > this.wizard.maxHp * steady.above!) share *= 1 - steady.value;
    const passed = this.value('share-damage');
    const ally = passed ? this.nearest(this.wizard.pos, this.summonsAlive()) : undefined;
    if (ally) {
      this.hit(source, ally, amount * share * passed, by, { kind: 'thorns' });
      share *= 1 - passed;
    }
    return share;
  }

  private afterWizardHit(source: Unit | null, dealt: number, by: string, kind: HitKind) {
    const { wizard } = this;
    if (wizard.hp <= 0) { this.kill(wizard, source ? source.name : by); return; }
    checkHealthPotions(this);
    const rescue = this.perk('rescue');
    if (rescue && !this.rescued && wizard.hp < wizard.maxHp * rescue.below!) { this.rescued = true; this.heal(rescue.value, 'rescue'); }
    if (kind !== 'attack') return;
    this.bonusArmour += this.value('armour-per-hit');
    if (source?.alive) {
      if (this.value('burn-attackers')) this.burn(source, this.value('burn-attackers'));
      if (this.value('slow-attackers') && source.range === 1) this.slow(source, this.value('slow-attackers'));
      if (this.value('thorns')) this.hit(wizard, source, dealt * this.value('thorns'), 'thorns', { kind: 'thorns' });
    }
    const ghost = this.perk('ghoststep');
    if (ghost && !this.outcome && this.now >= this.ghostReadyAt) this.ghoststep(ghost);
  }

  private ghoststep(perk: Perk) {
    const { wizard } = this;
    const foes = this.enemies();
    const safety = (v: Vec) => Math.min(99, ...foes.map((e) => this.gap(v, e)));
    let best: Vec | null = null;
    for (let y = 0; y < tuning.arena.height; y++) for (let x = 0; x < tuning.arena.width; x++) {
      const v = { x, y };
      if (distance(v, wizard.pos) !== perk.value || !this.isFree(v) || this.terrain.at(v) === '^') continue;
      if (!best || safety(v) > safety(best)) best = v;
    }
    if (!best) return;
    this.ghostReadyAt = this.now + perk.seconds! * 1000;
    this.emit({ type: 'proc', unit: wizard.id, text: 'Ghoststep!' });
    this.leap(wizard, best);
  }

  /** Follow-ups to one of the wizard's hits on an enemy that survived it. */
  private afterHit(target: Unit) {
    const execute = this.value('execute');
    if (execute && !target.boss && target.hp < target.maxHp * execute) {
      this.emit({ type: 'proc', unit: target.id, text: 'Executed!' });
      this.kill(target, 'Executioner');
      return;
    }
    const freeze = this.perk('freeze-slowed');
    if (freeze && this.isSlowed(target) && ++target.slowedHits % freeze.every! === 0) this.stun(target, freeze.value, { frozen: true });
  }

  private callHelp(unit: Unit) {
    const { enemy, count } = unit.behaviour!.callsAtHalf!;
    unit.calledHelp = true;
    for (let i = 0; i < count; i++) {
      const at = this.freeTileNear(unit.pos);
      if (!at) return;
      const helper = this.addEnemy(getEnemy(enemy), at);
      this.emit({ type: 'summon', unit: helper.id, at });
    }
  }

  /** `credited` kills belong to the wizard and set off on-kill effects. */
  kill(unit: Unit, by: string, credited = true) {
    if (!unit.alive) return;
    unit.hp = 0;
    unit.alive = false;
    this.emit({ type: 'death', unit: unit.id, by });
    if (unit === this.wizard) { this.finish('loss'); return; }
    if (unit.kind === 'summon') {
      this.gainMana(this.value('mana-per-fallen'));
      this.summonRage += this.value('summon-vengeance');
      const blast = this.value('summon-explode');
      if (blast && by !== 'time') for (const e of this.enemies()) if (!e.buried && this.gap(unit.pos, e) <= 1) this.hit(this.wizard, e, this.power * blast, 'Volatile Bones', { kind: 'spell' });
      return;
    }
    if (!unit.boss && unit.size === 1) this.lastFallen = { enemy: unit.defId, maxHp: unit.maxHp, damage: unit.damage };
    if (unit.burn && this.value('burn-spreads')) {
      for (const e of this.enemies()) if (this.gap(unit.pos, e) === 1) this.burn(e, unit.burn.stacks);
    }
    if (credited) {
      this.kills++;
      const double = this.perk('double-kill');
      const times = double && this.kills % double.every! === 0 ? 2 : 1;
      for (let i = 0; i < times; i++) this.onKill();
    }
    const blast = this.modifier('enemy-explode');
    if (blast) for (const u of [this.wizard, ...this.summonsAlive()]) {
      if (this.gap(u.pos, unit) <= 1) this.hit(null, u, blast * this.threat.damage, 'Exploding enemy', { kind: 'hazard' });
    }
    if (this.enemies().length === 0) this.finish('win');
  }

  private onKill() {
    const rites = this.perk('last-rites');
    if (rites && this.rng.chance(rites.chance!)) this.heal(rites.value, 'Last Rites');
    this.gainMana(this.value('mana-per-kill'));
    const grow = this.perk('damage-per-kill');
    if (grow) this.killDamage = Math.min(grow.max!, this.killDamage + grow.value);
    if (this.value('crit-after-kill')) this.nextCrit = true;
  }

  private finish(outcome: 'win' | 'loss') {
    if (this.outcome) return;
    if (outcome === 'win' && this.value('heal-per-room')) this.heal(this.value('heal-per-room'), 'Scavenger');
    this.outcome = outcome;
    this.emit({ type: 'end', won: outcome === 'win' });
  }

  stalemateMultiplier(): number {
    const { afterSeconds, bossAfterSeconds, damagePerSecond } = tuning.stalemate;
    const after = this.config.room?.kind === 'boss' ? bossAfterSeconds : afterSeconds;
    return 1 + damagePerSecond * Math.max(0, Math.floor(this.now / 1000 - after));
  }

  // --- Shields, healing and status effects -----------------------------------

  addShield(unit: Unit, amount: number) {
    const before = unit.shield;
    const strength = unit === this.wizard ? 1 + this.value('shield-strength') : 1;
    const cap = tuning.shieldCapOfMaxHp + (unit === this.wizard ? this.value('shield-cap') : 0);
    unit.shield = Math.min(unit.maxHp * cap, before + amount * strength);
    if (unit.shield > before) this.emit({ type: 'shield', unit: unit.id, amount: unit.shield - before });
  }

  /** Heals the wizard, and returns how much HP that restored. */
  heal(amount: number, by: string): number {
    const { wizard } = this;
    if (!wizard.alive) return 0;
    const full = amount * (this.loadout.stats.healing / 100) * (1 + this.modifier('healing'));
    const healed = Math.min(wizard.maxHp - wizard.hp, full);
    wizard.hp += healed;
    if (healed > 0) this.emit({ type: 'heal', unit: wizard.id, amount: healed, by });
    if (this.value('overheal-shield') && full > healed) this.addShield(wizard, full - healed);
    if (this.value('heal-mana')) this.gainMana(full);
    if (this.value('heal-summons')) for (const s of this.summonsAlive()) s.hp = Math.min(s.maxHp, s.hp + full);
    return healed;
  }

  /** Pauses both timers for the duration. Returns false if the unit is stunned or immune. */
  stun(unit: Unit, seconds: number, options: { full?: boolean; frozen?: boolean } = {}): boolean {
    if (!unit.alive || unit.stunImmuneUntil > this.now) return false;
    if (options.frozen && unit.boss) { this.slow(unit, tuning.status.bossFreezeSlow); return false; }
    const ms = seconds * 1000 * (unit.boss && !options.full ? tuning.bossStunShare : 1);
    unit.windup = null;
    unit.stunnedUntil = this.now + ms;
    if (options.frozen) { unit.frozenUntil = unit.stunnedUntil; this.emit({ type: 'status', unit: unit.id, status: 'freeze' }); }
    unit.stunImmuneUntil = unit.stunnedUntil + tuning.stunImmunitySeconds * 1000;
    unit.nextAttack = Math.max(unit.nextAttack, this.now) + ms;
    unit.nextStep = Math.max(unit.nextStep, this.now) + ms;
    this.emit({ type: 'stun', unit: unit.id, until: unit.stunnedUntil });
    return true;
  }

  root(unit: Unit, seconds: number) {
    if (!unit.alive || unit.boss) return;
    unit.rootedUntil = Math.max(unit.rootedUntil, this.now + seconds * 1000);
    this.emit({ type: 'status', unit: unit.id, status: 'root' });
  }

  /** The strongest slow applies. */
  slow(unit: Unit, percent: number) {
    if (!unit.alive) return;
    const boosted = Math.min(tuning.status.slowCap, percent + this.value('slow-strength'));
    const strongest = this.isSlowed(unit) ? Math.max(unit.slow!.percent, boosted) : boosted;
    unit.slow = { percent: strongest, until: this.now + tuning.status.slowSeconds * 1000 };
    this.emit({ type: 'status', unit: unit.id, status: 'slow' });
  }

  private burnMs() { return (tuning.status.burnSeconds + this.value('burn-seconds')) * 1000 * (1 + this.value('burn-duration')); }
  /** A new stack refreshes them all. */
  burn(unit: Unit, stacks: number) {
    if (!unit.alive || (unit === this.wizard && this.value('burn-immune'))) return;
    const total = Math.min(tuning.status.burnMaxStacks + this.value('burn-cap'), (unit.burn?.stacks ?? 0) + stacks);
    unit.burn = { stacks: total, until: this.now + this.burnMs(), nextPulse: unit.burn?.nextPulse ?? this.now + 1000 };
    this.emit({ type: 'status', unit: unit.id, status: 'burn' });
  }
  private burnPerSecond(unit: Unit) { return unit.burn!.stacks * tuning.status.burnSharePerStack * this.power * (1 + this.value('burn-damage')); }
  /** Deals everything the burn had left, at once. */
  combust(unit: Unit, by: string) {
    if (!unit.burn) return;
    const seconds = Math.max(0, unit.burn.until - this.now) / 1000;
    const damage = this.burnPerSecond(unit) * seconds;
    unit.burn = null;
    this.hit(this.wizard, unit, damage, by, { kind: 'spell', ignoresArmour: true });
  }

  /** The strongest poison applies, and lingers after its source ends. */
  poison(unit: Unit, damagePerSecond: number, mine = false) {
    const until = this.now + tuning.poisonLingerSeconds * 1000;
    if (!unit.poison) {
      unit.poison = { damagePerSecond, until, nextPulse: this.now + 1000, mine, doublings: 0 };
      this.emit({ type: 'status', unit: unit.id, status: 'poison' });
    } else {
      unit.poison.damagePerSecond = Math.max(unit.poison.damagePerSecond, damagePerSecond);
      unit.poison.until = until;
    }
  }

  /** Pushes a unit straight away from the wizard. Walls and units hurt it, and pits swallow it. */
  push(unit: Unit, tiles: number) {
    if (!unit.alive || unit.boss) return;
    const dir = directionTo(this.wizard.pos, unit.pos);
    const start = unit.pos;
    let moved = 0;
    while (moved < tiles && this.isFree(add(unit.pos, dir))) {
      unit.pos = add(unit.pos, dir);
      moved++;
    }
    const pit = moved < tiles && this.terrain.at(add(unit.pos, dir)) === 'O' ? add(unit.pos, dir) : null;
    const collided = moved < tiles && !pit;
    unit.from = start;
    unit.stepStart = this.now;
    unit.stepEnd = this.now + moved * tuning.push.secondsPerTile * 1000;
    unit.nextStep = Math.max(unit.nextStep, unit.stepEnd);
    this.emit({ type: 'push', unit: unit.id, from: start, to: unit.pos, collided });
    if (pit) {
      this.emit({ type: 'pit', unit: unit.id, at: pit });
      const survives = unit.elite || unit.defId === 'mimic';
      unit.hp -= survives ? unit.maxHp * tuning.terrain.pitShareForToughEnemies : unit.hp;
      if (unit.hp <= 0) this.kill(unit, 'pit');
    } else if (collided) {
      this.shatter(add(unit.pos, dir));
      this.hit(this.wizard, unit, this.power * tuning.push.collisionPower, 'collision', { kind: 'collision' });
    }
  }

  // --- The loop ----------------------------------------------------------

  /** Advances the fight by one tick. Units act in the order they joined, wizard first. */
  tick() {
    if (this.outcome) return;
    this.now += TICK_MS;
    for (let i = 0; i < this.units.length && !this.outcome; i++) {
      const unit = this.units[i];
      if (unit.alive && unit.buried && this.now >= unit.behaviour!.burrows! * 1000) this.surface(unit);
      if (!unit.alive || unit.buried || unit.behaviour?.still || this.isStunned(unit)) continue;
      if (unit === this.wizard) actWizard(this);
      else minionAct(this, unit);
    }
    if (!this.outcome) this.tickHazards();
  }

  /** Spikes, burn and poison, after everyone has acted. */
  private tickHazards() {
    const { state, cycle } = spikes(this.now);
    this.poisonTiles = this.poisonTiles.filter((p) => p.until > this.now);
    for (let i = 0; i < this.units.length; i++) {
      const unit = this.units[i];
      if (this.outcome) return;
      if (!unit.alive || this.isBuried(unit)) continue;
      if (unit.expires !== null && unit.expires <= this.now) { this.kill(unit, 'time'); continue; }
      if (state === 'up' && unit.spikedIn !== cycle && this.tilesOf(unit).some((t) => this.terrain.at(t) === '^')) {
        unit.spikedIn = cycle;
        this.hit(null, unit, tuning.terrain.spikes.damage, 'Spike trap', { kind: 'hazard' });
      }
      for (const p of this.poisonTiles) {
        if (p.mine === (unit.kind === 'enemy') && this.tilesOf(unit).some((t) => same(p.at, t))) this.poison(unit, p.damagePerSecond, p.mine);
      }
      if (unit.alive && unit.poison && unit.poison.nextPulse <= this.now) {
        const { damagePerSecond, until, mine } = unit.poison;
        unit.poison.nextPulse += 1000;
        if (unit.poison.nextPulse > until) unit.poison = null;
        this.hit(mine ? this.wizard : null, unit, damagePerSecond, 'Poison', { kind: 'dot', ignoresShield: true });
      }
      if (unit.alive && unit.burn && unit.burn.nextPulse <= this.now) {
        const damage = this.burnPerSecond(unit);
        unit.burn.nextPulse += 1000;
        const over = unit.burn.nextPulse > unit.burn.until;
        this.hit(this.wizard, unit, damage, 'Burn', { kind: 'dot', ignoresArmour: true });
        if (over) unit.burn = null;
      }
    }
  }

  /** What survives into the next room. */
  carry(): Carry {
    return {
      hp: this.wizard.hp, mana: this.mana, charges: this.belt.map((s) => s.charges),
      shield: this.value('keep-shield') ? this.wizard.shield : 0, undyingUsed: this.undyingUsed,
      summons: this.summonsAlive().filter((s) => s.expires === null).map((s) => ({ defId: s.defId, hp: s.hp, raisedFrom: s.raisedFrom })),
    };
  }
}

export interface FightResult {
  won: boolean; seconds: number; startHp: number; endHp: number;
  /** All damage that reached HP, before any healing. */
  hpLost: number;
  potionsUsed: number; killedBy: string | null; manaAtEnd: number; attackersAtEnd: number;
}

const MAX_TICKS = 10 * 60 * tuning.ticksPerSecond;

export function summarise(fight: Fight): FightResult {
  let hpLost = 0, potionsUsed = 0;
  let killedBy: string | null = null;
  for (const e of fight.events) {
    if (e.type === 'hit' && e.target === fight.wizard.id) hpLost += e.hpLost;
    if (e.type === 'potion') potionsUsed++;
    if (e.type === 'death' && e.unit === fight.wizard.id) killedBy = e.by;
  }
  return {
    won: fight.outcome === 'win', seconds: fight.now / 1000, startHp: fight.startHp, endHp: fight.wizard.hp,
    hpLost, potionsUsed, killedBy, manaAtEnd: fight.mana,
    attackersAtEnd: fight.enemies().filter((e) => fight.gap(fight.wizard.pos, e) <= e.range).length,
  };
}

/** Plays a fight to its end. A fight that can't end is a bug, so it throws. */
export function finish(fight: Fight) {
  for (let i = 0; i < MAX_TICKS && !fight.outcome; i++) fight.tick();
  if (!fight.outcome) throw new Error(`Fight never ended: seed ${fight.config.seed}, ${fight.config.kit.weapon.item}, ${fight.config.room?.layout}`);
}

export function runFight(config: FightConfig): { result: FightResult; events: FightEvent[] } {
  const fight = new Fight(config);
  finish(fight);
  return { result: summarise(fight), events: fight.events };
}
