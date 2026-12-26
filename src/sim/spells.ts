import { getSummon } from './content';
import type { Fight } from './fight';
import { add, directionTo, distance } from './grid';
import type { SpellCondition, SpellDef, SpellEffect, Unit, Vec } from './types';

export const adjacentEnemies = (fight: Fight, at: Vec): Unit[] => enemiesWithin(fight, at, 1);
const visible = (fight: Fight) => fight.enemies().filter((e) => !fight.isBuried(e));
const enemiesWithin = (fight: Fight, at: Vec, radius: number) => visible(fight).filter((e) => fight.gap(at, e) <= radius);

/** Weakest summon that has enough enemies beside it. */
function burstCandidate(fight: Fight, summon: string, min: number): Unit | undefined {
  return fight.summonsAlive(summon)
    .filter((s) => adjacentEnemies(fight, s.pos).length >= min)
    .sort((a, b) => a.hp - b.hp || a.id - b.id)[0];
}

/** The enemy a Voidling could eat right now. It must be beside one. */
function meal(fight: Fight, share: number): Unit | undefined {
  const voidlings = fight.summonsAlive('voidling');
  return fight.enemies().find((e) => !e.boss && e.hp < e.maxHp * share && voidlings.some((v) => fight.gap(v.pos, e) <= 1));
}

/** Whether a "when" rule holds. Rules about the target are checked by `targetAllowed`. */
export function conditionMet(fight: Fight, when: SpellCondition | null): boolean {
  if (!when) return true;
  const { wizard } = fight;
  switch (when.type) {
    case 'adjacent-enemies': return adjacentEnemies(fight, wizard.pos).length >= when.min;
    case 'own-shield': return wizard.shield >= when.min;
    case 'no-shield': return wizard.shield <= 0;
    case 'own-hp-below': return wizard.hp < wizard.maxHp * when.share;
    case 'own-hp-above': return wizard.hp > wizard.maxHp * when.share;
    case 'summons-below': return fight.summonsAlive(when.summon).length < when.count + fight.value('summon-limit');
    case 'summons-at-least': return fight.summonsAlive(when.summon).length >= when.count && (fight.furyUntil[when.summon] ?? 0) <= fight.now;
    case 'summon-beside-enemies': return !!burstCandidate(fight, when.summon, when.min);
    case 'enemies-within': return enemiesWithin(fight, wizard.pos, when.radius).length >= when.min;
    case 'enemies-alive': return visible(fight).length >= when.min;
    case 'enemies-poisoned': return fight.enemies().filter((e) => e.poison && e.poison.doublings < 2).length >= when.min;
    case 'can-unearth': return !!fight.lastFallen && fight.summonsAlive('raised').length === 0;
    case 'can-devour': return !!meal(fight, when.share);
    default: return true;
  }
}

export function targetAllowed(fight: Fight, spell: SpellDef, target: Unit): boolean {
  const { when } = spell;
  switch (when?.type) {
    case 'target-burn': return (target.burn?.stacks ?? 0) >= when.min;
    case 'target-hp-below': return target.hp < target.maxHp * when.share;
    case 'target-not-rooted': return !target.boss && target.rootedUntil <= fight.now && fight.gap(fight.wizard.pos, target) > target.range;
    case 'target-not-poisoned': return !target.poison;
    default: return true;
  }
}

export function castSpell(fight: Fight, spell: SpellDef, target: Unit | null) {
  const { wizard, loadout } = fight;
  const cost = fight.spellCost(spell);
  // Bonuses that depend on mana look at it before the spell is paid for.
  const manaShare = fight.mana / loadout.stats.maxMana;
  fight.castBonus = fight.value('spell-damage')
    + loadout.perks.reduce((sum, p) => sum + (p.type === 'overflow' && manaShare >= p.above! ? p.value : 0), 0);
  const aboveHalf = manaShare > 0.5;

  fight.mana -= cost;
  const freeSummon = spell.role === 'summon' && !fight.freeSummonUsed && fight.value('first-summon-free') > 0;
  if (spell.role === 'summon') fight.freeSummonUsed = true;
  const refund = fight.perk('refund');
  if (refund && cost >= refund.min!) fight.gainMana(cost * refund.value);
  const shieldPer = fight.perk('shield-per-mana');
  if (shieldPer) {
    const before = Math.floor(fight.manaSpent / shieldPer.every!);
    fight.manaSpent += cost;
    for (let i = before; i < Math.floor(fight.manaSpent / shieldPer.every!); i++) fight.addShield(wizard, shieldPer.value);
  }
  wizard.hp -= hpCost(fight, spell);

  fight.spendAttack(wizard);
  const first = fight.spellsCast === 0;
  fight.spellsCast++;
  const echo = fight.perk('echo');
  let times = 1;
  if (echo && fight.spellsCast % echo.every! === 0) { times++; fight.emit({ type: 'proc', unit: wizard.id, text: 'Echo!' }); }
  if (first && fight.value('first-spell-twice')) { times++; fight.emit({ type: 'proc', unit: wizard.id, text: 'Twinned!' }); }

  for (let i = 0; i < times && !fight.outcome; i++) {
    if (target && !target.alive) {
      // An echo of a killing blow finds someone else.
      target = fight.nearest(wizard.pos, visible(fight).filter((e) => fight.canHit(wizard.pos, e, wizard.range))) ?? null;
      if (!target) break;
    }
    apply(fight, spell, target, aboveHalf, freeSummon && i === 0);
  }
  fight.castBonus = 0;
  fight.afterAction();
}

export const hpCost = (fight: Fight, spell: SpellDef) => (spell.hp ?? 0) + fight.value('spell-hp-cost');

function apply(fight: Fight, spell: SpellDef, target: Unit | null, aboveHalf: boolean, extraSummon: boolean) {
  // Targets are only known once each effect resolves, so the event is filled in as they do.
  fight.emit({ type: 'cast', spell: spell.id, targets: [], at: target?.pos ?? fight.wizard.pos });
  const cast = fight.events[fight.events.length - 1] as { targets: number[]; at: Vec };
  // Everyone the spell reaches is chosen up front, so a push can't move them out of the next effect.
  const reach = new Map<string, Unit[]>();
  const units = (effect: SpellEffect & { to: string }) => {
    if (!reach.has(effect.to)) reach.set(effect.to, reached(fight, effect, target));
    const list = reach.get(effect.to)!;
    for (const u of list) if (!cast.targets.includes(u.id)) cast.targets.push(u.id);
    return list;
  };
  for (const effect of spell.effects) {
    if (fight.outcome) return;
    applyEffect(fight, spell, effect, target, cast, units, aboveHalf, extraSummon);
  }
  const { pos } = fight.wizard;
  for (const effect of spell.effects) {
    if (effect.type !== 'damage') continue;
    if (effect.to === 'area' && target) fight.shatterWithin(target.pos, (v) => near(v, target.pos));
    if (effect.to === 'within' || effect.to === 'adjacent') fight.shatterWithin(pos, (v) => distance(v, pos) <= (effect.radius ?? 1));
    if (target && spell.target === 'enemy-in-range') fight.shotThrough(pos, target.pos);
  }
}

function reached(fight: Fight, effect: SpellEffect & { to: string }, target: Unit | null): Unit[] {
  const { wizard } = fight;
  switch (effect.to) {
    case 'target': return target ? [target] : [];
    case 'adjacent': return adjacentEnemies(fight, wizard.pos);
    case 'within': return enemiesWithin(fight, wizard.pos, ('radius' in effect && effect.radius) || 1);
    case 'all': return visible(fight);
    case 'chain': {
      const e = effect as { jumps?: number; jumpRange?: number };
      return target ? chain(fight, target, e.jumps ?? 0, e.jumpRange ?? 1) : [];
    }
    case 'area': return target ? visible(fight).filter((e) => fight.tilesOf(e).some((t) => near(t, target.pos))) : [];
    case 'line': {
      if (!target) return [];
      // The target, then the tiles behind it.
      const dir = directionTo(wizard.pos, target.pos);
      const tiles = [target.pos];
      while (tiles.length < ((effect as { tiles?: number }).tiles ?? 1)) tiles.push(add(tiles[tiles.length - 1], dir));
      return visible(fight).filter((e) => tiles.some((t) => fight.gap(t, e) === 0));
    }
    default: return [];
  }
}
/** Inside the 3x3 square around a tile. */
const near = (a: Vec, b: Vec) => Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1;

function applyEffect(
  fight: Fight, spell: SpellDef, effect: SpellEffect, target: Unit | null, cast: { targets: number[]; at: Vec },
  units: (effect: SpellEffect & { to: string }) => Unit[], aboveHalf: boolean, extraSummon: boolean,
) {
  const { wizard } = fight;
  switch (effect.type) {
    case 'damage': {
      let damage = fight.power * (aboveHalf && effect.powerAboveHalfMana ? effect.powerAboveHalfMana : effect.power);
      const list = units(effect);
      if (effect.spendShield) { damage += wizard.shield; wizard.shield = 0; }
      let dealt = 0;
      for (const unit of list) dealt += fight.hit(wizard, unit, damage, spell.id, { kind: 'spell' });
      if (effect.healShare) fight.heal(dealt * effect.healShare, spell.name);
      const bounce = fight.value('ricochet');
      if (bounce && effect.to === 'target' && target) {
        const second = fight.nearest(target.pos, visible(fight).filter((e) => e !== target));
        if (second) { cast.targets.push(second.id); fight.hit(wizard, second, damage * bounce, spell.id, { kind: 'spell' }); }
      }
      return;
    }
    case 'shield': fight.addShield(wizard, effect.amount); return;
    case 'push': for (const unit of units(effect)) fight.push(unit, effect.tiles); return;
    case 'stun': for (const unit of units(effect)) fight.stun(unit, effect.seconds); return;
    case 'freeze': for (const unit of units(effect)) fight.stun(unit, effect.seconds, { frozen: true }); return;
    case 'root': for (const unit of units(effect)) fight.root(unit, effect.seconds); return;
    case 'slow': for (const unit of units(effect)) fight.slow(unit, effect.percent); return;
    case 'burn': for (const unit of units(effect)) fight.burn(unit, effect.stacks); return;
    case 'combust': for (const unit of units(effect)) fight.combust(unit, spell.id); return;
    case 'cloud':
      if (!target) return;
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
        const at = add(target.pos, { x, y });
        if (fight.terrain.walkable(at)) fight.poisonTiles.push({ at, until: fight.now + effect.seconds * 1000, damagePerSecond: fight.power * effect.power, mine: true });
      }
      return;
    case 'contagion':
      for (const unit of fight.enemies()) if (unit.poison && unit.poison.doublings < 2) {
        unit.poison.damagePerSecond *= 2;
        unit.poison.doublings++;
        cast.targets.push(unit.id);
      }
      return;
    case 'summon':
      for (let i = 0; i < (effect.count ?? 1) + (extraSummon ? 1 : 0); i++) {
        const at = summonTile(fight);
        if (!at) return;
        const unit = fight.addSummon(getSummon(effect.summon), at, effect.seconds);
        cast.at = at;
        fight.emit({ type: 'summon', unit: unit.id, at });
      }
      return;
    case 'summon-frenzy': fight.furyUntil[effect.summon] = fight.now + effect.seconds * 1000; return;
    case 'unearth': {
      const at = summonTile(fight);
      if (!at || !fight.lastFallen) return;
      const unit = fight.addRaised(fight.lastFallen.enemy, fight.lastFallen.maxHp * effect.hpShare, at);
      unit.damage = fight.lastFallen.damage;
      cast.at = at;
      fight.emit({ type: 'summon', unit: unit.id, at });
      return;
    }
    case 'stoneform': fight.stoneformUntil = fight.now + effect.seconds * 1000; return;
    case 'devour': {
      const prey = meal(fight, effect.share);
      if (!prey) return;
      cast.targets.push(prey.id);
      fight.heal(effect.heal, spell.name);
      fight.kill(prey, spell.id);
      return;
    }
    case 'detonate': {
      const bomb = burstCandidate(fight, effect.summon, effect.minEnemies);
      if (!bomb) return;
      cast.at = bomb.pos;
      const victims = adjacentEnemies(fight, bomb.pos);
      fight.kill(bomb, spell.id);
      for (const unit of victims) {
        cast.targets.push(unit.id);
        fight.hit(wizard, unit, fight.power * effect.power, spell.id, { kind: 'spell' });
      }
      return;
    }
  }
}

/** The first target, then the nearest unhit enemy to each one in turn. */
function chain(fight: Fight, first: Unit, jumps: number, jumpRange: number): Unit[] {
  const hit = [first];
  while (hit.length <= jumps) {
    const last = hit[hit.length - 1];
    const next = fight.nearest(last.pos, visible(fight).filter((e) => !hit.includes(e)));
    if (!next || distance(last.pos, next.pos) > jumpRange) break;
    hit.push(next);
  }
  return hit;
}

/** The free tile closest to the wizard, leaning toward the nearest enemy. */
function summonTile(fight: Fight): Vec | null {
  const { wizard } = fight;
  return fight.freeTileNear(wizard.pos, fight.nearest(wizard.pos, fight.enemies())?.pos);
}
