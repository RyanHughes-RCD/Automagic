import { styles } from './content';
import type { Fight } from './fight';
import { add, DIRECTIONS, directionTo } from './grid';
import { checkManaPotions } from './potions';
import { spikes } from './terrain';
import { adjacentEnemies, castSpell, conditionMet, hpCost, targetAllowed } from './spells';
import type { SpellDef, StyleBehaviour, Unit, Vec } from './types';

/** One tick of the wizard: act if the attack timer is ready, then move if there is time. */
export function actWizard(fight: Fight) {
  const { wizard } = fight;
  if (!fight.canStep(wizard)) return;
  const style = styles[fight.loadout.style].behaviour!;
  if (fight.canAttack(wizard)) {
    checkManaPotions(fight);
    attack(fight, style);
  }
  if (!fight.outcome) move(fight, style);
}

function pickTarget(fight: Fight, style: StyleBehaviour, list: Unit[]): Unit | undefined {
  if (style.targeting === 'nearest') return fight.nearest(fight.wizard.pos, list);
  const lowest = Math.min(...list.map((u) => u.hp));
  return fight.nearest(fight.wizard.pos, list.filter((u) => u.hp === lowest));
}

const enemiesInRange = (fight: Fight) =>
  fight.opponentsOf(fight.wizard).filter((e) => fight.canHit(fight.wizard.pos, e, fight.wizard.range));

/** Enemies a spell could be aimed at right now. */
const targetsFor = (fight: Fight, spell: SpellDef) =>
  (spell.target === 'adjacent-enemy' ? adjacentEnemies(fight, fight.wizard.pos) : enemiesInRange(fight)).filter((e) => targetAllowed(fight, spell, e));

/** Style decides which kind of spell goes first. Within a kind, situational spells beat ones that are always ready. */
export function spellOrder(spells: SpellDef[], style: StyleBehaviour): SpellDef[] {
  const rank = (s: SpellDef) => style.priority.indexOf(s.role) * 2 + (s.when ? 0 : 1);
  return [...spells].sort((a, b) => rank(a) - rank(b));
}

/** Whether there is mana for a spell, on top of what the style keeps back for control spells. */
export function willPay(fight: Fight, spell: SpellDef): boolean {
  const cost = fight.spellCost(spell);
  const style = styles[fight.loadout.style].behaviour!;
  const savesMana = cost > 0 && spell.role === 'damage' && fight.loadout.spells.some((s) => s.role === 'control');
  return cost + (savesMana ? style.manaReserve * fight.loadout.stats.maxMana : 0) <= fight.mana;
}

/** Whether mana and the cast rule allow a spell right now. The screen uses this too. */
export function spellReady(fight: Fight, spell: SpellDef): boolean {
  if (!willPay(fight, spell) || hpCost(fight, spell) >= fight.wizard.hp) return false;
  if (!conditionMet(fight, spell.when)) return false;
  if (spell.effects.every((e) => e.type === 'push')) return adjacentEnemies(fight, fight.wizard.pos).some((e) => !e.boss);
  return spell.target === 'none' || targetsFor(fight, spell).length > 0;
}

function attack(fight: Fight, style: StyleBehaviour) {
  const { wizard } = fight;
  const inRange = enemiesInRange(fight);
  const spell = spellOrder(fight.loadout.spells, style).find((s) => spellReady(fight, s));
  if (spell) {
    const pool = spell.target === 'none' ? [] : targetsFor(fight, spell);
    const pushes = spell.effects.some((e) => e.type === 'push');
    const target = pool.length ? (pushes ? pickPushTarget(fight, style, pool) : pickTarget(fight, style, pool)!) : null;
    if (target) wizard.facing = directionTo(wizard.pos, target.pos);
    castSpell(fight, spell, target);
  } else if (inRange.length) {
    fight.basicAttack(wizard, pickTarget(fight, style, inRange)!);
  }
}

/** Prefers an enemy that would land in a pit or on spikes. Bosses can't be pushed. */
function pickPushTarget(fight: Fight, style: StyleBehaviour, pool: Unit[]): Unit {
  const movable = pool.filter((u) => !u.boss);
  const doomed = movable.filter((u) => {
    const dir = directionTo(fight.wizard.pos, u.pos);
    const first = add(u.pos, dir), second = add(first, dir);
    const land = fight.isFree(first) ? second : first;
    return fight.terrain.at(land) === 'O' || (fight.terrain.at(land) === '^' && spikes(fight.now).state !== 'down');
  });
  return pickTarget(fight, style, doomed.length ? doomed : movable.length ? movable : pool)!;
}

function move(fight: Fight, style: StyleBehaviour) {
  const { wizard } = fight;
  if (fight.terrain.at(wizard.pos) === '^' && spikes(fight.now).state === 'warning') {
    const off = DIRECTIONS.map((dir) => add(wizard.pos, dir)).find((v) => fight.isFree(v) && fight.terrain.at(v) !== '^');
    if (off) { fight.step(wizard, off); return; }
  }
  const enemies = fight.opponentsOf(wizard);
  const nearest = fight.nearest(wizard.pos, enemies);
  if (!nearest) return;

  if (style.movement === 'hold' && holdGround(fight)) return;
  if (fight.gap(wizard.pos, nearest) <= style.retreatWithin) {
    // Never let a retreat delay the next attack.
    if (wizard.nextAttack - fight.now >= wizard.stepMs) {
      const to = retreatTile(fight, enemies);
      if (to) fight.step(wizard, to);
    }
    return;
  }
  if (enemiesInRange(fight).length) {
    if (style.usesCover) takeCover(fight, enemies);
    return;
  }

  if (style.movement === 'behind-summons' && !mayAdvance(fight, nearest)) return;
  fight.stepToward(wizard, style.movement === 'close' ? pickTarget(fight, style, enemies)! : nearest, style.movement !== 'close');
}

/** Guardians look for a nearby tile that few enemies can reach at once, then wait there. Returns false to give up and advance. */
function holdGround(fight: Fight): boolean {
  const { wizard } = fight;
  if (fight.outOfPatience(wizard)) return false;
  const openSides = (v: Vec) => fight.terrain.neighbours(v).length;
  const better = fight.terrain.neighbours(wizard.pos)
    .filter((v) => fight.isFree(v) && fight.terrain.at(v) === '.' && openSides(v) < openSides(wizard.pos))
    .sort((a, b) => openSides(a) - openSides(b))[0];
  if (better && fight.opponentsOf(wizard).every((e) => fight.gap(better, e) > 2)) fight.step(wizard, better);
  return true;
}

/** Between attacks, steps out of ranged enemies' sight if a pillar is close enough to get back in time. */
function takeCover(fight: Fight, enemies: Unit[]) {
  const { wizard } = fight;
  if (wizard.nextAttack - fight.now < wizard.stepMs) return;
  const shooters = enemies.filter((e) => e.range > 1);
  const exposed = (v: Vec) => shooters.some((e) => e.range > 0 && fight.gap(v, e) <= e.range && fight.terrain.clearShot(e.pos, v));
  if (!exposed(wizard.pos)) return;
  const cover = DIRECTIONS.map((dir) => add(wizard.pos, dir))
    .find((v) => fight.isFree(v) && fight.terrain.at(v) !== '^' && !exposed(v) && enemies.every((e) => fight.gap(v, e) > 1));
  if (cover) fight.step(wizard, cover);
}

/** Advance only behind a summon, or when there is no way left to raise one. */
function mayAdvance(fight: Fight, target: Unit): boolean {
  if (fight.outOfPatience(fight.wizard)) return true;
  const summons = fight.summonsAlive();
  if (summons.length) {
    const own = fight.gap(fight.wizard.pos, target);
    return summons.some((s) => fight.gap(s.pos, target) < own - 1);
  }
  return !fight.loadout.spells.some((s) => s.role === 'summon' && fight.spellCost(s) <= fight.mana);
}

/** The free neighbouring tile furthest from trouble, but only if it gets away from the closest enemy. */
function retreatTile(fight: Fight, enemies: Unit[]): Vec | null {
  const closest = (v: Vec) => Math.min(...enemies.map((e) => fight.gap(v, e)));
  const total = (v: Vec) => enemies.reduce((sum, e) => sum + fight.gap(v, e), 0);
  const here = closest(fight.wizard.pos);
  const options = DIRECTIONS.map((dir) => add(fight.wizard.pos, dir)).filter((v) => fight.isFree(v) && fight.terrain.at(v) !== '^' && closest(v) > here);
  if (!options.length) return null;
  return options.reduce((a, b) => (closest(b) - closest(a) || total(b) - total(a)) > 0 ? b : a);
}
