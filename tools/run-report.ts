import { kitWith, type Kit } from '../src/sim/loadout';
import { Run, type Door } from '../src/sim/run';
import type { Difficulty } from '../src/sim/content';
import { Rng } from '../src/sim/rng';

export type Policy = 'random' | 'careful';

/** Safer rooms first when hurt, richer rooms first when healthy. Hidden doors rank in the middle. */
export function careful(run: Run): number {
  const health = run.carry.hp / run.loadout.stats.maxHp;
  const worth: Record<Door['kind'], number> = { heal: health < 0.8 ? 9 : 2, spring: 5, treasure: 7, shrine: 4, combat: 3, elite: health > 0.8 ? 3.5 : 0, boss: 0 };
  const score = (d: Door) => (d.hidden ? 3.2 : worth[d.kind]);
  return run.doors.reduce((best, d, i) => (score(d) > score(run.doors[best]) ? i : best), 0);
}

export function playRun(kit: Kit, seed: number, policy: Policy, on: { map?: string; difficulty?: Difficulty; bosses?: number } = {}): Run {
  const run = new Run({ seed, kit, map: on.map ?? 'forest', difficulty: on.difficulty });
  const rng = new Rng(seed ^ 0x5bd1e995);
  while (run.phase !== 'dead' && run.phase !== 'extracted') {
    if (run.phase === 'fight') run.finishFight();
    else if (run.phase === 'gate') run.choose(run.atBoss && run.bossesBeaten >= (on.bosses ?? 1) ? 'extract' : 'push');
    else run.choose({ door: policy === 'careful' ? careful(run) : Math.floor(rng.next() * run.doors.length) });
  }
  return run;
}

export function runReport(weapon: string, policy: Policy, count: number, firstSeed: number) {
  const killedBy: Record<string, number> = {};
  const reached = [0, 0, 0];
  let fights = 0, hpLost = 0, seconds = 0;
  for (let i = 0; i < count; i++) {
    const run = playRun(kitWith(weapon), firstSeed + i, policy);
    [4, 8, 12].forEach((room, n) => { if (run.cleared >= room) reached[n]++; });
    if (run.killedBy) killedBy[run.killedBy] = (killedBy[run.killedBy] ?? 0) + 1;
    for (const room of run.log) if (room.seconds > 0) { fights++; hpLost += room.hpBefore - room.hpAfter; seconds += room.seconds; }
  }
  return {
    weapon, policy, runs: count, gate1: reached[0] / count, gate2: reached[1] / count, boss: reached[2] / count,
    hpLostPerFight: hpLost / fights, secondsPerFight: seconds / fights, killedBy,
  };
}
