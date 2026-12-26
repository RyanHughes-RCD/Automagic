import { getEnemy, layouts, TICK_MS, tuning } from './content';
import { resolveDamage } from './damage';
import { add, directionTo, distance, firstStep, same } from './grid';
import { buildLoadout, type Kit, type Loadout } from './loadout';
import { createBelt, checkPotions, type BeltSlot } from './potions';
import { Rng } from './rng';
import type { EnemyDef, FightEvent, NewEvent, SummonDef, Unit, Vec } from './types';
import { actWizard } from './wizard';

export interface FightConfig {
  seed: number;
  kit: Kit;
  /** Share of Max HP at the start. Milestone 2 will pass carried-over HP here. */
  startHpShare?: number;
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
  private readonly tiles: string[];

  constructor(readonly config: FightConfig) {
    this.rng = new Rng(config.seed);
    this.loadout = buildLoadout(config.kit);
    this.belt = createBelt(this.loadout.potions);
    const { stats, weapon } = this.loadout;
    this.mana = stats.maxMana;

    const layout = this.rng.pick(layouts);
    const formation = this.rng.pick(layout.formations);
    const mirrored = this.rng.chance(0.5);
    const place = (x: number, y: number): Vec => ({ x: mirrored ? tuning.arena.width - 1 - x : x, y });
    this.formation = formation.id + (mirrored ? ' (mirrored)' : '');
    this.tiles = mirrored ? layout.tiles.map((row) => [...row].reverse().join('')) : layout.tiles;

    this.wizard = this.addUnit({
      kind: 'wizard', defId: 'wizard', name: 'Wizard', art: 'wizard', pos: place(...layout.wizard),
      hp: stats.maxHp, armour: stats.armour, damage: stats.power * tuning.wizard.basicAttackPower,
      range: weapon.range ?? 1, attackSeconds: tuning.wizard.attackSeconds / (1 + stats.haste / 100),
      stepSeconds: tuning.wizard.stepSeconds, facing: { x: 0, y: -1 },
    });
    this.wizard.hp *= config.startHpShare ?? 1;
    this.startHp = this.wizard.hp;
    for (const [id, x, y] of formation.enemies) this.addEnemy(getEnemy(id), place(x, y));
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
    };
    this.units.push(unit);
    return unit;
  }

  addEnemy(def: EnemyDef, pos: Vec): Unit {
    const scale = tuning.difficulty.easy;
    return this.addUnit({
      ...def, kind: 'enemy', defId: def.id, pos, hp: def.hp * scale.hp, damage: def.damage * scale.damage,
      facing: { x: 0, y: 1 },
    });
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
  /** Hook for pillars and pits in milestone 2. */
  isFloor(v: Vec): boolean { return this.tiles[v.y]?.[v.x] === '.'; }
  isFree(v: Vec): boolean { return this.isFloor(v) && !this.units.some((u) => u.alive && same(u.pos, v)); }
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
  spendAttack(unit: Unit) { unit.nextAttack = this.readyAfter(unit.nextAttack, unit.attackMs); }

  step(unit: Unit, to: Vec) {
    unit.facing = directionTo(unit.pos, to);
    unit.from = unit.pos;
    unit.pos = to;
    unit.stepStart = this.now;
    unit.nextStep = this.readyAfter(unit.nextStep, unit.stepMs);
    unit.stepEnd = unit.nextStep;
    this.emit({ type: 'step', unit: unit.id, to });
  }

  /** Steps along the shortest route until the target is in range. Waits if the way is blocked. */
  stepToward(unit: Unit, target: Unit) {
    const inRange = (v: Vec) => distance(v, target.pos) <= unit.range;
    const clear = firstStep(unit.pos, inRange, (v) => this.isFree(v));
    // Blocked by a crowd: queue up behind it.
    const to = clear ?? firstStep(unit.pos, inRange, (v) => this.isFloor(v));
    if (to && this.isFree(to)) this.step(unit, to);
  }

  basicAttack(unit: Unit, target: Unit) {
    unit.facing = directionTo(unit.pos, target.pos);
    this.spendAttack(unit);
    this.emit({ type: 'attack', unit: unit.id, target: target.id });
    this.hit(unit, target, unit.damage, 'basic');
    if (unit === this.wizard) this.gainMana(tuning.wizard.manaPerBasicHit);
  }

  gainMana(amount: number) { this.mana = Math.min(this.loadout.stats.maxMana, this.mana + amount); }

  hit(source: Unit, target: Unit, base: number, by: string, options: { canCrit?: boolean } = {}) {
    if (!target.alive || this.outcome) return;
    // Only the wizard's own attacks and spells can be critical.
    const crit = source === this.wizard && options.canCrit !== false
      && this.rng.chance(this.loadout.stats.critChance / 100);
    const { absorbed, hpLost } = resolveDamage({
      base, critMultiplier: crit ? tuning.wizard.critMultiplier : 1,
      bonusMultiplier: source.kind === 'enemy' ? this.stalemateMultiplier() : 1,
      armour: target.armour, shield: target.shield, hp: target.hp,
    });
    target.shield -= absorbed;
    target.hp -= hpLost;
    this.emit({ type: 'hit', source: source.id, target: target.id, by, hpLost, absorbed, crit });
    if (target.hp <= 0) this.kill(target, by === 'basic' ? source.name : by);
    else if (target === this.wizard) checkPotions(this);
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
  stun(unit: Unit, seconds: number): boolean {
    if (!unit.alive || unit.stunImmuneUntil > this.now) return false;
    const ms = seconds * 1000;
    unit.stunnedUntil = this.now + ms;
    unit.stunImmuneUntil = unit.stunnedUntil + tuning.stunImmunitySeconds * 1000;
    unit.nextAttack = Math.max(unit.nextAttack, this.now) + ms;
    unit.nextStep = Math.max(unit.nextStep, this.now) + ms;
    this.emit({ type: 'stun', unit: unit.id, until: unit.stunnedUntil });
    return true;
  }

  /** Pushes a unit straight away from the wizard. Hitting a wall or unit hurts it. */
  push(unit: Unit, tiles: number) {
    if (!unit.alive) return;
    const dir = directionTo(this.wizard.pos, unit.pos);
    const start = unit.pos;
    let moved = 0;
    while (moved < tiles && this.isFree(add(unit.pos, dir))) {
      unit.pos = add(unit.pos, dir);
      moved++;
    }
    const collided = moved < tiles;
    const travel = moved * tuning.push.secondsPerTile * 1000;
    unit.from = start;
    unit.stepStart = this.now;
    unit.stepEnd = this.now + travel;
    unit.nextStep = Math.max(unit.nextStep, unit.stepEnd);
    this.emit({ type: 'push', unit: unit.id, from: start, to: unit.pos, collided });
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
      else this.actMinion(unit);
    }
  }

  /** Thornlings and skeletons: walk to the nearest opponent and hit it. */
  private actMinion(unit: Unit) {
    if (!this.canStep(unit)) return;
    const target = this.nearest(unit.pos, this.opponentsOf(unit));
    if (!target) return;
    if (distance(unit.pos, target.pos) > unit.range) this.stepToward(unit, target);
    else if (this.canAttack(unit)) this.basicAttack(unit, target);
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

export function runFight(config: FightConfig): { result: FightResult; events: FightEvent[] } {
  const fight = new Fight(config);
  for (let i = 0; i < MAX_TICKS && !fight.outcome; i++) fight.tick();
  if (!fight.outcome) throw new Error(`Seed ${config.seed} with ${config.kit.weapon} never ended`);
  return { result: summarise(fight), events: fight.events };
}
