import { getSummon } from './content';
import type { Fight } from './fight';
import { add, DIRECTIONS, distance } from './grid';
import type { SpellCondition, SpellDef, SpellEffect, Unit, Vec } from './types';

export const adjacentEnemies = (fight: Fight, at: Vec): Unit[] =>
  fight.enemies().filter((e) => distance(e.pos, at) === 1);

/** Weakest summon that has enough enemies beside it. */
function burstCandidate(fight: Fight, summon: string, min: number): Unit | undefined {
  return fight.summonsAlive(summon)
    .filter((s) => adjacentEnemies(fight, s.pos).length >= min)
    .sort((a, b) => a.hp - b.hp || a.id - b.id)[0];
}

export function conditionMet(fight: Fight, when: SpellCondition | null): boolean {
  if (!when) return true;
  switch (when.type) {
    case 'adjacent-enemies': return adjacentEnemies(fight, fight.wizard.pos).length >= when.min;
    case 'own-shield': return fight.wizard.shield >= when.min;
    case 'summons-below': return fight.summonsAlive(when.summon).length < when.count;
    case 'summon-beside-enemies': return !!burstCandidate(fight, when.summon, when.min);
  }
}

export function castSpell(fight: Fight, spell: SpellDef, target: Unit | null) {
  fight.mana -= spell.mana;
  fight.spendAttack(fight.wizard);
  // Targets are only known once each effect resolves, so the event is filled in as they do.
  const cast = { type: 'cast' as const, spell: spell.id, targets: [] as number[], at: target?.pos ?? fight.wizard.pos };
  fight.emit(cast);
  const event = fight.events[fight.events.length - 1] as { targets: number[]; at: Vec };
  for (const effect of spell.effects) {
    if (fight.outcome) return;
    applyEffect(fight, spell, effect, target, event);
  }
}

function applyEffect(
  fight: Fight, spell: SpellDef, effect: SpellEffect, target: Unit | null, cast: { targets: number[]; at: Vec },
) {
  const { wizard } = fight;
  const power = fight.loadout.stats.power;
  const strike = (units: Unit[], damage: number) => {
    for (const unit of units) {
      cast.targets.push(unit.id);
      fight.hit(wizard, unit, damage, spell.id);
    }
  };
  switch (effect.type) {
    case 'damage': {
      if (effect.to === 'target') { if (target) strike([target], power * effect.power); return; }
      if (effect.to === 'chain') { if (target) strike(chain(fight, target, effect.jumps, effect.jumpRange), power * effect.power); return; }
      let damage = power * effect.power;
      if (effect.spendShield) { damage += wizard.shield; wizard.shield = 0; }
      strike(adjacentEnemies(fight, wizard.pos), damage);
      return;
    }
    case 'shield': fight.addShield(wizard, effect.amount); return;
    case 'push': if (target) { cast.targets.push(target.id); fight.push(target, effect.tiles); } return;
    case 'stun':
      for (const unit of adjacentEnemies(fight, wizard.pos)) {
        if (fight.stun(unit, effect.seconds)) cast.targets.push(unit.id);
      }
      return;
    case 'summon': {
      const at = summonTile(fight);
      if (!at) return;
      const unit = fight.addSummon(getSummon(effect.summon), at);
      cast.at = at;
      fight.emit({ type: 'summon', unit: unit.id, at });
      return;
    }
    case 'detonate': {
      const bomb = burstCandidate(fight, effect.summon, effect.minEnemies);
      if (!bomb) return;
      cast.at = bomb.pos;
      const victims = adjacentEnemies(fight, bomb.pos);
      fight.kill(bomb, spell.id);
      strike(victims, power * effect.power);
      return;
    }
  }
}

/** The first target, then the nearest unhit enemy to each one in turn. */
function chain(fight: Fight, first: Unit, jumps: number, jumpRange: number): Unit[] {
  const hit = [first];
  while (hit.length <= jumps) {
    const last = hit[hit.length - 1];
    const next = fight.nearest(last.pos, fight.enemies().filter((e) => !hit.includes(e)));
    if (!next || distance(last.pos, next.pos) > jumpRange) break;
    hit.push(next);
  }
  return hit;
}

/** The free tile closest to the wizard, leaning toward the nearest enemy. */
function summonTile(fight: Fight): Vec | null {
  const { wizard } = fight;
  const threat = fight.nearest(wizard.pos, fight.enemies());
  let ring: Vec[] = [wizard.pos];
  const seen = new Set([`${wizard.pos.x},${wizard.pos.y}`]);
  while (ring.length) {
    const next: Vec[] = [];
    for (const at of ring) for (const dir of DIRECTIONS) {
      const to = add(at, dir);
      const key = `${to.x},${to.y}`;
      if (seen.has(key) || !fight.isFloor(to)) continue;
      seen.add(key);
      next.push(to);
    }
    const free = next.filter((v) => fight.isFree(v));
    if (free.length) {
      return threat ? free.reduce((a, b) => (distance(b, threat.pos) < distance(a, threat.pos) ? b : a)) : free[0];
    }
    ring = next;
  }
  return null;
}
