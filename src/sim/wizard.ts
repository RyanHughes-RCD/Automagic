import { styles } from './content';
import type { Fight } from './fight';
import { add, DIRECTIONS, directionTo, distance } from './grid';
import { adjacentEnemies, castSpell, conditionMet } from './spells';
import type { SpellDef, StyleBehaviour, Unit, Vec } from './types';

/** One tick of the wizard: act if the attack timer is ready, then move if there is time. */
export function actWizard(fight: Fight) {
  const { wizard } = fight;
  if (!fight.canStep(wizard)) return;
  const style = styles[fight.loadout.style].behaviour!;
  if (fight.canAttack(wizard)) attack(fight, style);
  if (!fight.outcome) move(fight, style);
}

function pickTarget(fight: Fight, style: StyleBehaviour, list: Unit[]): Unit | undefined {
  if (style.targeting === 'nearest') return fight.nearest(fight.wizard.pos, list);
  const lowest = Math.min(...list.map((u) => u.hp));
  return fight.nearest(fight.wizard.pos, list.filter((u) => u.hp === lowest));
}

const enemiesInRange = (fight: Fight) =>
  fight.enemies().filter((e) => distance(e.pos, fight.wizard.pos) <= fight.wizard.range);

/** Style decides which kind of spell goes first. Within a kind, situational spells beat ones that are always ready. */
export function spellOrder(spells: SpellDef[], style: StyleBehaviour): SpellDef[] {
  const rank = (s: SpellDef) => style.priority.indexOf(s.role) * 2 + (s.when ? 0 : 1);
  return [...spells].sort((a, b) => rank(a) - rank(b));
}

/** Whether mana and the cast rule allow a spell right now. The screen uses this too. */
export function spellReady(fight: Fight, spell: SpellDef): boolean {
  if (spell.mana > fight.mana) return false;
  const style = styles[fight.loadout.style].behaviour!;
  const savesMana = spell.role === 'damage' && fight.loadout.spells.some((s) => s.role === 'control');
  const reserve = savesMana ? style.manaReserve * fight.loadout.stats.maxMana : 0;
  if (fight.mana - spell.mana < reserve) return false;
  if (!conditionMet(fight, spell.when)) return false;
  if (spell.target === 'enemy-in-range') return enemiesInRange(fight).length > 0;
  if (spell.target === 'adjacent-enemy') return adjacentEnemies(fight, fight.wizard.pos).length > 0;
  return true;
}

function attack(fight: Fight, style: StyleBehaviour) {
  const { wizard } = fight;
  const inRange = enemiesInRange(fight);
  const spell = spellOrder(fight.loadout.spells, style).find((s) => spellReady(fight, s));
  if (spell) {
    const pool = spell.target === 'none' ? [] : spell.target === 'adjacent-enemy' ? adjacentEnemies(fight, wizard.pos) : inRange;
    const target = pool.length ? pickTarget(fight, style, pool)! : null;
    if (target) wizard.facing = directionTo(wizard.pos, target.pos);
    castSpell(fight, spell, target);
  } else if (inRange.length) {
    fight.basicAttack(wizard, pickTarget(fight, style, inRange)!);
  }
}

function move(fight: Fight, style: StyleBehaviour) {
  const { wizard } = fight;
  const enemies = fight.enemies();
  const nearest = fight.nearest(wizard.pos, enemies);
  if (!nearest) return;

  if (distance(wizard.pos, nearest.pos) <= style.retreatWithin) {
    // Never let a retreat delay the next attack.
    if (wizard.nextAttack - fight.now >= wizard.stepMs) {
      const to = retreatTile(fight, enemies);
      if (to) fight.step(wizard, to);
    }
    return;
  }
  if (enemiesInRange(fight).length) return;

  if (style.movement === 'behind-summons' && !mayAdvance(fight, nearest)) return;
  fight.stepToward(wizard, style.movement === 'close' ? pickTarget(fight, style, enemies)! : nearest);
}

/** Advance only behind a summon, or when there is no way left to raise one. */
function mayAdvance(fight: Fight, target: Unit): boolean {
  const summons = fight.summonsAlive();
  if (summons.length) {
    const own = distance(fight.wizard.pos, target.pos);
    return summons.some((s) => distance(s.pos, target.pos) < own - 1);
  }
  return !fight.loadout.spells.some((s) => s.role === 'summon' && s.mana <= fight.mana);
}

/** The free neighbouring tile furthest from trouble, but only if it gets away from the closest enemy. */
function retreatTile(fight: Fight, enemies: Unit[]): Vec | null {
  const closest = (v: Vec) => Math.min(...enemies.map((e) => distance(v, e.pos)));
  const total = (v: Vec) => enemies.reduce((sum, e) => sum + distance(v, e.pos), 0);
  const here = closest(fight.wizard.pos);
  const options = DIRECTIONS.map((dir) => add(fight.wizard.pos, dir)).filter((v) => fight.isFree(v) && closest(v) > here);
  if (!options.length) return null;
  return options.reduce((a, b) => (closest(b) - closest(a) || total(b) - total(a)) > 0 ? b : a);
}
