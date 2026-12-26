import { getEnemy, getLayout, getSummon, layouts, TICK_MS, tuning } from './content';
import { resolveDamage } from './damage';
import { add, directionTo, distance, firstStep, same } from './grid';
import { buildLoadout, type Kit, type Loadout } from './loadout';
import { createBelt, checkPotions, type BeltSlot } from './potions';
import { minionAct } from './minions';
import { Rng } from './rng';
import { spikes, Terrain } from './terrain';
import type { BoonDef, EnemyDef, FightEvent, FormationDef, LayoutDef, NewEvent, RoomKind, SummonDef, Unit, Vec } from './types';
import { actWizard } from './wizard';

export interface FightConfig {
  seed: number;
  kit: Kit;
  /** Share of Max HP at the start, for test fights. A run uses `carry` instead. */
  startHpShare?: number;
  /** Defaults to an ordinary fight in the open clearing. */
  room?: { kind: RoomKind; layout: string };
  carry?: Carry;
  boons?: BoonDef[];
}
/** What the wizard brings from the last room. */
export interface Carry { hp: number; mana: number; charges: number[]; summons: { defId: string; hp: number }[] }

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
  healthPotionReadyAt = 0;
  mana: number;
  /** Milliseconds since the fight began. */
  now = 0;
  outcome: 'win' | 'loss' | null = null;
  readonly terrain: Terrain;
  /** Poisoned ground left by enemies. */
  poisonTiles: { at: Vec; until: number; damagePerSecond: number }[] = [];

  constructor(readonly config: FightConfig) {
    this.rng = new Rng(config.seed);
    this.loadout = buildLoadout(config.kit, config.boons);
    this.belt = createBelt(this.loadout.potions);
    const { stats, weapon } = this.loadout;
    this.mana = Math.min(stats.maxMana, config.carry?.mana ?? stats.maxMana);
    config.carry?.charges.forEach((charges, i) => { if (this.belt[i]) this.belt[i].charges = charges; });

    const room = config.room ?? { kind: 'combat' as const, layout: 'open-clearing' };
    const layout = getLayout(room.layout);
    // Test fights use Thornlings alone.
    const formation = this.rng.pick(config.room ? layout.formations : layout.formations.slice(0, 3));
    const mirrored = this.rng.chance(0.5);
    const place = (x: number, y: number): Vec => ({ x: mirrored ? tuning.arena.width - 1 - x : x, y });
    this.formation = formation.id + (mirrored ? ' (mirrored)' : '');
    this.terrain = new Terrain(mirrored ? layout.tiles.map((row) => [...row].reverse().join('')) : layout.tiles);

    this.wizard = this.addUnit({
      kind: 'wizard', defId: 'wizard', name: 'Wizard', art: 'wizard', pos: place(...layout.wizard),
      hp: stats.maxHp, armour: stats.armour, damage: stats.power * tuning.wizard.basicAttackPower,
      range: weapon.range ?? 1, attackSeconds: tuning.wizard.attackSeconds / (1 + stats.haste / 100),
      stepSeconds: tuning.wizard.stepSeconds, facing: { x: 0, y: -1 },
    });
    this.wizard.hp = config.carry ? Math.min(stats.maxHp, config.carry.hp) : stats.maxHp * (config.startHpShare ?? 1);
    this.startHp = this.wizard.hp;
    for (const { defId, hp } of config.carry?.summons ?? []) {
      const at = this.freeTileNear(this.wizard.pos);
      if (at) { const s = this.addSummon(getSummon(defId), at); s.hp = Math.min(s.maxHp, hp); }
    }
    const { roomBudget } = tuning.difficulty.easy;
    if (room.kind === 'boss') for (const [id, x, y] of formation.enemies) this.addEnemy(getEnemy(id), place(x, y));
    else if (room.kind === 'mimic') this.addEnemy(getEnemy('mimic'), place(3, 1));
    else if (room.kind === 'elite') {
      const [[id, x, y], ...rest] = formation.enemies;
      this.addEnemy(getEnemy(id), place(x, y), true);
      for (const [escort, ex, ey] of spend(rest, roomBudget * tuning.elite.escortBudgetShare)) this.addEnemy(getEnemy(escort), place(ex, ey));
    } else for (const [id, x, y] of spend(formation.enemies, roomBudget)) this.addEnemy(getEnemy(id), place(x, y));
  }

  // --- Setup -------------------------------------------------------------

  private addUnit(u: {
    kind: Unit['kind']; defId: string; name: string; art: string; pos: Vec; hp: number; armour: number;
    damage: number; range: number; attackSeconds: number; stepSeconds: number; facing: Vec;
  }): Unit {
    const unit: Unit = {
      id: this.units.length, kind: u.kind, defId: u.defId, name: u.name, art: u.art,
      pos: u.pos, from: u.pos, stepStart: this.now, stepEnd: this.now, facing: u.facing,
      hp: u.hp, maxHp: u.hp, shield: 0, armour: u.armour, damage: u.damage, range: u.range,
      attackMs: u.attackSeconds * 1000, stepMs: u.stepSeconds * 1000,
      nextAttack: this.now, nextStep: this.now, stunnedUntil: 0, stunImmuneUntil: 0, alive: true,
      elite: false, boss: false, behaviour: null, attacksMade: 0, poison: null, windup: null, calledHelp: false, spikedIn: -1,
    };
    this.units.push(unit);
    return unit;
  }

  addEnemy(def: EnemyDef, pos: Vec, elite = false): Unit {
    const scale = tuning.difficulty.easy;
    const extra = elite ? tuning.elite : { hp: 1, damage: 1 };
    const unit = this.addUnit({
      ...def, kind: 'enemy', defId: def.id, pos, hp: def.hp * scale.hp * extra.hp,
      damage: def.damage * scale.damage * extra.damage, facing: { x: 0, y: 1 },
    });
    unit.elite = elite;
    unit.boss = !!def.behaviour.boss;
    unit.behaviour = def.behaviour;
    if (elite) unit.name = `Elite ${def.name}`;
    return unit;
  }

  addSummon(def: SummonDef, pos: Vec): Unit {
    const share = this.loadout.stats.summonPower / 100;
    return this.addUnit({
      ...def, kind: 'summon', defId: def.id, pos, hp: def.hp * share,
      damage: this.loadout.stats.power * def.powerShare * share, facing: { x: 0, y: -1 },
    });
  }

  // --- Questions about the arena -----------------------------------------

  enemies(): Unit[] { return this.units.filter((u) => u.alive && u.kind === 'enemy'); }
  summonsAlive(defId?: string): Unit[] {
    return this.units.filter((u) => u.alive && u.kind === 'summon' && (!defId || u.defId === defId));
  }
  isOccupied(v: Vec): boolean { return this.units.some((u) => u.alive && same(u.pos, v)); }
  canHit(from: Vec, to: Vec, range: number): boolean {
    const d = distance(from, to);
    return d <= range && (d <= 1 || this.terrain.clearShot(from, to));
  }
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
  isFree(v: Vec): boolean { return this.terrain.walkable(v) && !this.units.some((u) => u.alive && same(u.pos, v)); }
  opponentsOf(unit: Unit): Unit[] {
    return this.units.filter((u) => u.alive && (u.kind === 'enemy') !== (unit.kind === 'enemy'));
  }
  /** Nearest by steps. Ties go to the oldest unit, so the wizard comes first. */
  nearest(from: Vec, list: Unit[]): Unit | undefined {
    let best: Unit | undefined;
    for (const u of list) if (!best || distance(from, u.pos) < distance(from, best.pos)) best = u;
    return best;
  }

  // --- Actions -----------------------------------------------------------

  emit(event: NewEvent) { this.events.push({ t: this.now, ...event } as FightEvent); }

  /** Carries leftover time into the next action, so 0.35 s averages out exactly on 0.1 s ticks. */
  private readyAfter(readyAt: number, duration: number) {
    return (readyAt > this.now - TICK_MS ? readyAt : this.now) + duration;
  }
  isStunned(unit: Unit) { return unit.stunnedUntil > this.now; }
  canStep(unit: Unit) { return unit.nextStep <= this.now; }
  canAttack(unit: Unit) { return unit.nextAttack <= this.now; }
  /** Ready to attack for a while, but never in reach. Stops units pacing around each other forever. */
  outOfPatience(unit: Unit) { return this.now - unit.nextAttack > tuning.patienceSeconds * 1000; }
  spendAttack(unit: Unit) { unit.nextAttack = this.readyAfter(unit.nextAttack, unit.attackMs); }

  step(unit: Unit, to: Vec) {
    unit.facing = directionTo(unit.pos, to);
    unit.from = unit.pos;
    unit.pos = to;
    unit.stepStart = this.now;
    const slow = this.terrain.at(to) === '~' ? tuning.terrain.brambleStepMultiplier : 1;
    unit.nextStep = this.readyAfter(unit.nextStep, unit.stepMs * slow);
    unit.stepEnd = unit.nextStep;
    this.emit({ type: 'step', unit: unit.id, to });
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

  /** Steps along the shortest route until the target is in range. Waits if the way is blocked. */
  stepToward(unit: Unit, target: Unit, avoidsSpikes = false): boolean {
    const inRange = (v: Vec) => this.canHit(v, target.pos, unit.range);
    const { state } = spikes(this.now);
    const safe = (v: Vec) => this.terrain.at(v) !== '^' || (!avoidsSpikes && state === 'down');
    // Best route first. The last one queues up behind a crowd.
    const to = firstStep(unit.pos, inRange, (v) => this.isFree(v) && safe(v))
      ?? firstStep(unit.pos, inRange, (v) => this.terrain.walkable(v) && safe(v));
    if (!to || !this.isFree(to)) return false;
    this.step(unit, to);
    return true;
  }

  basicAttack(unit: Unit, target: Unit) {
    unit.facing = directionTo(unit.pos, target.pos);
    this.spendAttack(unit);
    unit.attacksMade++;
    this.emit({ type: 'attack', unit: unit.id, target: target.id });
    this.hit(unit, target, unit.damage, 'basic');
    if (unit === this.wizard) this.gainMana(tuning.wizard.manaPerBasicHit);
  }

  gainMana(amount: number) { this.mana = Math.min(this.loadout.stats.maxMana, this.mana + amount); }

  hit(source: Unit | null, target: Unit, base: number, by: string, options: { canCrit?: boolean; ignoresShield?: boolean } = {}) {
    if (!target.alive || this.outcome) return;
    // Only the wizard's own attacks and spells can be critical.
    const crit = source === this.wizard && options.canCrit !== false
      && this.rng.chance(this.loadout.stats.critChance / 100);
    const { absorbed, hpLost } = resolveDamage({
      base, critMultiplier: crit ? tuning.wizard.critMultiplier : 1,
      bonusMultiplier: !source ? 1 : source.kind === 'enemy' ? this.stalemateMultiplier() : 1 + this.loadout.damageBonus,
      armour: target.armour, shield: options.ignoresShield ? 0 : target.shield, hp: target.hp,
    });
    target.shield -= absorbed;
    target.hp -= hpLost;
    this.emit({ type: 'hit', source: source?.id ?? null, target: target.id, by, hpLost, absorbed, crit });
    if (target.hp <= 0) this.kill(target, source && source !== this.wizard ? source.name : by);
    else if (target === this.wizard) checkPotions(this);
    else if (target.behaviour?.callsAtHalf && !target.calledHelp && target.hp <= target.maxHp / 2) this.callHelp(target);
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

  kill(unit: Unit, by: string) {
    unit.hp = 0;
    unit.alive = false;
    this.emit({ type: 'death', unit: unit.id, by });
    if (unit === this.wizard) this.finish('loss');
    else if (unit.kind === 'enemy' && this.enemies().length === 0) this.finish('win');
  }

  private finish(outcome: 'win' | 'loss') {
    this.outcome = outcome;
    this.emit({ type: 'end', won: outcome === 'win' });
  }

  stalemateMultiplier(): number {
    const { afterSeconds, damagePerSecond } = tuning.stalemate;
    return 1 + damagePerSecond * Math.max(0, Math.floor(this.now / 1000 - afterSeconds));
  }

  addShield(unit: Unit, amount: number) {
    const before = unit.shield;
    unit.shield = Math.min(unit.maxHp * tuning.shieldCapOfMaxHp, before + amount);
    this.emit({ type: 'shield', unit: unit.id, amount: unit.shield - before });
  }

  heal(unit: Unit, amount: number): number {
    const healed = Math.min(unit.maxHp - unit.hp, amount * (this.loadout.stats.healing / 100));
    unit.hp += healed;
    return healed;
  }

  /** Pauses both timers for the duration. Returns false if the unit is stunned or immune. */
  stun(unit: Unit, seconds: number, full = false): boolean {
    if (!unit.alive || unit.stunImmuneUntil > this.now) return false;
    const ms = seconds * 1000 * (unit.boss && !full ? tuning.bossStunShare : 1);
    unit.windup = null;
    unit.stunnedUntil = this.now + ms;
    unit.stunImmuneUntil = unit.stunnedUntil + tuning.stunImmunitySeconds * 1000;
    unit.nextAttack = Math.max(unit.nextAttack, this.now) + ms;
    unit.nextStep = Math.max(unit.nextStep, this.now) + ms;
    this.emit({ type: 'stun', unit: unit.id, until: unit.stunnedUntil });
    return true;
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
    const travel = moved * tuning.push.secondsPerTile * 1000;
    unit.from = start;
    unit.stepStart = this.now;
    unit.stepEnd = this.now + travel;
    unit.nextStep = Math.max(unit.nextStep, unit.stepEnd);
    this.emit({ type: 'push', unit: unit.id, from: start, to: unit.pos, collided });
    if (pit) {
      this.emit({ type: 'pit', unit: unit.id, at: pit });
      const tough = unit.elite || unit.defId === 'mimic';
      const loss = tough ? unit.maxHp * tuning.terrain.pitShareForToughEnemies : unit.hp;
      unit.hp = Math.max(0, unit.hp - loss);
      if (unit.hp <= 0) this.kill(unit, 'pit');
    }
    if (collided) {
      this.hit(this.wizard, unit, this.loadout.stats.power * tuning.push.collisionPower, 'collision', { canCrit: false });
    }
  }

  // --- The loop ----------------------------------------------------------

  /** Advances the fight by one tick. Units act in the order they joined, wizard first. */
  tick() {
    if (this.outcome) return;
    this.now += TICK_MS;
    for (let i = 0; i < this.units.length && !this.outcome; i++) {
      const unit = this.units[i];
      if (!unit.alive || this.isStunned(unit)) continue;
      if (unit === this.wizard) actWizard(this);
      else minionAct(this, unit);
    }
    if (!this.outcome) this.tickHazards();
  }

  /** Spikes and poison, after everyone has acted. */
  private tickHazards() {
    const { state, cycle } = spikes(this.now);
    this.poisonTiles = this.poisonTiles.filter((p) => p.until > this.now);
    for (const unit of this.units) {
      if (this.outcome) return;
      if (!unit.alive) continue;
      if (state === 'up' && unit.spikedIn !== cycle && this.terrain.at(unit.pos) === '^') {
        unit.spikedIn = cycle;
        this.hit(null, unit, tuning.terrain.spikes.damage, 'Spike trap');
        if (!unit.alive) continue;
      }
      if (unit.kind !== 'enemy') for (const p of this.poisonTiles) if (same(p.at, unit.pos)) this.poison(unit, p.damagePerSecond);
      if (unit.poison && unit.poison.nextPulse <= this.now) {
        const { damagePerSecond, until } = unit.poison;
        unit.poison.nextPulse += 1000;
        if (unit.poison.nextPulse > until) unit.poison = null;
        this.hit(null, unit, damagePerSecond, 'Poison', { ignoresShield: true });
      }
    }
  }

  /** The strongest poison applies, and lingers after its source ends. */
  poison(unit: Unit, damagePerSecond: number) {
    const until = this.now + tuning.poisonLingerSeconds * 1000;
    if (!unit.poison) unit.poison = { damagePerSecond, until, nextPulse: this.now + 1000 };
    else { unit.poison.damagePerSecond = Math.max(unit.poison.damagePerSecond, damagePerSecond); unit.poison.until = until; }
  }

  /** What survives into the next room. */
  carry(): Carry {
    return {
      hp: this.wizard.hp, mana: this.mana, charges: this.belt.map((s) => s.charges),
      summons: this.summonsAlive().map((s) => ({ defId: s.defId, hp: s.hp })),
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
    attackersAtEnd: fight.enemies().filter((e) => distance(e.pos, fight.wizard.pos) <= e.range).length,
  };
}

/** Plays a fight to its end. A fight that can't end is a bug, so it throws. */
export function finish(fight: Fight) {
  for (let i = 0; i < MAX_TICKS && !fight.outcome; i++) fight.tick();
  if (!fight.outcome) throw new Error(`Fight never ended: seed ${fight.config.seed}, ${fight.config.kit.weapon}, ${fight.config.room?.layout}`);
}

export function runFight(config: FightConfig): { result: FightResult; events: FightEvent[] } {
  const fight = new Fight(config);
  finish(fight);
  return { result: summarise(fight), events: fight.events };
}
