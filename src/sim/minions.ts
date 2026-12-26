import { tuning } from './content';
import type { Fight } from './fight';
import { add, DIRECTIONS, directionTo, distance, same } from './grid';
import type { Unit, Vec } from './types';

/** One tick of an enemy or summon. What makes each enemy special comes from its `behaviour` data. */
export function minionAct(fight: Fight, unit: Unit) {
  if (unit.windup) {
    if (fight.now >= unit.windup.at) (unit.behaviour!.slam ? slam : charge)(fight, unit);
    return;
  }
  if (!fight.canStep(unit)) return;
  const opponents = fight.opponentsOf(unit);
  const target = unit.behaviour?.targeting === 'wizard' && !fight.outOfPatience(unit) ? fight.wizard : fight.nearest(unit.pos, opponents);
  if (!target) return;
  const ready = fight.canAttack(unit);

  if (ready && chargeDue(unit) && startCharge(fight, unit, target)) return;
  if (ready && slamDue(unit) && fight.gap(unit.pos, target) <= unit.behaviour!.slam!.radius) { startSlam(fight, unit); return; }
  if (ready && shieldAlly(fight, unit)) return;
  if (ready && unit.behaviour?.lunge && unit.attacksMade === 0) lunge(fight, unit, target);

  if (fight.inReach(unit, target)) {
    if (ready) { strike(fight, unit, target); return; }
    if (unit.behaviour?.stepsBack) stepBack(fight, unit, opponents);
  } else if (!fight.stepToward(unit, target) && ready) {
    // Something is in the way. If it can be hit, hit it.
    const blocker = fight.nearest(unit.pos, opponents.filter((o) => fight.inReach(unit, o)));
    if (blocker) strike(fight, unit, blocker);
  }
}

function strike(fight: Fight, unit: Unit, target: Unit) {
  fight.basicAttack(unit, target);
  const poison = unit.behaviour?.poisonTile;
  if (!poison || fight.outcome) return;
  const scale = (unit.elite ? tuning.elite.damage : 1) * fight.threat.damage;
  fight.poisonTiles = fight.poisonTiles.filter((p) => !same(p.at, target.pos));
  fight.poisonTiles.push({ at: target.pos, until: fight.now + poison.seconds * 1000, damagePerSecond: poison.damagePerSecond * scale, mine: false });
}

function stepBack(fight: Fight, unit: Unit, opponents: Unit[]) {
  // One retreat per shot, so a slow wizard can still catch it.
  if (unit.retreatedAt === unit.attacksMade || !opponents.some((o) => distance(o.pos, unit.pos) === 1)) return;
  const room = (v: Vec) => Math.min(...opponents.map((o) => distance(o.pos, v)));
  const away = DIRECTIONS.map((d) => add(unit.pos, d)).filter((v) => fight.isFree(v) && fight.terrain.at(v) !== '^' && room(v) > 1);
  if (away.length && fight.step(unit, away.reduce((a, b) => (room(b) > room(a) ? b : a)))) unit.retreatedAt = unit.attacksMade;
}

/** Leaps to a free tile beside the target, if one is close enough. */
function lunge(fight: Fight, unit: Unit, target: Unit) {
  const gap = distance(unit.pos, target.pos);
  if (gap < 2) return;
  const landing = DIRECTIONS.map((d) => add(target.pos, d))
    .filter((v) => fight.isFree(v) && distance(v, unit.pos) <= unit.behaviour!.lunge!)
    .sort((a, b) => distance(a, unit.pos) - distance(b, unit.pos))[0];
  if (landing) fight.leap(unit, landing);
}

const chargeDue = (unit: Unit) => {
  const every = unit.behaviour?.charge?.every;
  return !!every && unit.attacksMade % every === every - 1;
};

function startCharge(fight: Fight, unit: Unit, target: Unit): boolean {
  if (unit.pos.x !== target.pos.x && unit.pos.y !== target.pos.y) return false;
  const dir = directionTo(unit.pos, target.pos);
  const { tiles } = fight.terrain.line(unit.pos, dir);
  if (!tiles.some((t) => same(t, target.pos))) return false;
  unit.facing = dir;
  unit.windup = { tiles, dir, at: fight.now + unit.behaviour!.charge!.windupSeconds * 1000 };
  fight.emit({ type: 'windup', unit: unit.id, tiles, until: unit.windup.at });
  return true;
}

/** Runs down the marked line, hitting everyone on it, and stops before the first unit still standing. */
function charge(fight: Fight, unit: Unit) {
  const { tiles, dir } = unit.windup!;
  const { power, pillarStunSeconds } = unit.behaviour!.charge!;
  unit.windup = null;
  unit.attacksMade++;
  fight.spendAttack(unit);
  for (const foe of fight.opponentsOf(unit)) {
    if (tiles.some((t) => same(t, foe.pos))) fight.hit(unit, foe, unit.damage * power, 'charge');
  }
  if (fight.outcome) return;
  let end = unit.pos;
  for (const t of tiles) { if (!fight.isFree(t)) break; end = t; }
  if (!same(end, unit.pos)) fight.leap(unit, end);
  const reachedEnd = tiles.length > 0 && same(end, tiles[tiles.length - 1]);
  const stunned = reachedEnd && fight.terrain.line(unit.pos, dir).stoppedBy === '#';
  fight.emit({ type: 'charge', unit: unit.id, tiles, stunned });
  if (stunned) fight.stun(unit, pillarStunSeconds, { full: true });
}

const slamDue = (unit: Unit) => {
  const every = unit.behaviour?.slam?.every;
  return !!every && unit.attacksMade % every === every - 1;
};

function startSlam(fight: Fight, unit: Unit) {
  const { radius, windupSeconds } = unit.behaviour!.slam!;
  const tiles: Vec[] = [];
  const { width, height } = tuning.arena;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const gap = fight.gap({ x, y }, unit);
    if (gap > 0 && gap <= radius && !'#O'.includes(fight.terrain.at({ x, y }))) tiles.push({ x, y });
  }
  unit.windup = { tiles, dir: { x: 0, y: 1 }, at: fight.now + windupSeconds * 1000 };
  fight.emit({ type: 'windup', unit: unit.id, tiles, until: unit.windup.at });
}

function slam(fight: Fight, unit: Unit) {
  const { tiles } = unit.windup!;
  unit.windup = null;
  unit.attacksMade++;
  fight.spendAttack(unit);
  fight.emit({ type: 'charge', unit: unit.id, tiles, stunned: false });
  for (const foe of fight.opponentsOf(unit)) {
    if (tiles.some((t) => same(t, foe.pos))) fight.hit(unit, foe, unit.damage * unit.behaviour!.slam!.power, 'slam');
  }
  tiles.forEach((t) => fight.shatter(t));
}

/** Crystal Shamans spend every third action on an ally. */
function shieldAlly(fight: Fight, unit: Unit): boolean {
  const rule = unit.behaviour?.shieldsAlly;
  if (!rule || unit.attacksMade % rule.every !== rule.every - 1) return false;
  const ally = fight.nearest(unit.pos, fight.enemies().filter((e) => e !== unit));
  if (!ally) return false;
  unit.attacksMade++;
  fight.spendAttack(unit);
  fight.addShield(ally, rule.amount * fight.threat.hp);
  return true;
}
