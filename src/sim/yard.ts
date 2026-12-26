import { getEnemy } from './content';
import { Fight } from './fight';
import type { Kit } from './loadout';
import { willPay } from './wizard';

export const DUMMY = 'training-dummy';
export interface YardReport { damagePerSecond: number; healingPerKill: number | null; secondsOfMana: number | null }

/** One dummy that never falls, or three copies of an enemy the player has met. */
export const yardFight = (kit: Kit, enemy: string, seed: number) =>
  new Fight({ seed, kit, yard: { enemy, count: enemy === DUMMY || getEnemy(enemy).behaviour.boss ? 1 : 3 } });

const SECONDS = 30, TRIES = 12;

/** Averages a dozen practice fights. It states numbers and leaves the conclusion to the player. */
export function yardReport(kit: Kit, enemy: string): YardReport {
  let damage = 0, seconds = 0, healing = 0, kills = 0, ranDry = 0, dryAt = 0;
  for (let seed = 1; seed <= TRIES; seed++) {
    const fight = yardFight(kit, enemy, seed);
    const { spells } = fight.loadout;
    const offence = spells.filter((s) => s.role === 'damage' || s.role === 'summon');
    const main = offence.length ? offence : spells;
    let dry = false;
    while (!fight.outcome && fight.now < SECONDS * 1000) {
      fight.tick();
      if (!dry && !main.some((s) => willPay(fight, s))) { dry = true; ranDry++; dryAt += fight.now / 1000; }
    }
    seconds += fight.now / 1000;
    for (const e of fight.events) {
      if (e.type === 'hit' && fight.units[e.target].kind === 'enemy') damage += e.hpLost + e.absorbed;
      if (e.type === 'heal') healing += e.amount;
      if (e.type === 'death' && fight.units[e.unit].kind === 'enemy') kills++;
    }
  }
  return { damagePerSecond: damage / seconds, healingPerKill: kills ? healing / kills : null, secondsOfMana: ranDry > TRIES / 2 ? dryAt / ranDry : null };
}
