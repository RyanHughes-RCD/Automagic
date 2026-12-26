import type { Door, Run } from './run';

/** Picks a door. Safe heads for healing when hurt, and rich takes elites and chests whenever it can stand up. Hidden doors rank in the middle. */
export function careful(run: Run, mode: 'safe' | 'rich' = 'safe'): number {
  const health = run.carry.hp / run.loadout.stats.maxHp;
  const rich = mode === 'rich';
  const worth: Record<Door['kind'], number> = {
    heal: health < (rich ? 0.45 : 0.8) ? 9 : 2, spring: rich ? 3.1 : 5, treasure: 7, shrine: 4, combat: 3,
    elite: health > (rich ? 0.5 : 0.8) ? (rich ? 8 : 3.5) : 0, boss: 0,
  };
  const score = (d: Door) => (d.hidden ? 3.2 : worth[d.kind]);
  return run.doors.reduce((best, d, i) => (score(d) > score(run.doors[best]) ? i : best), 0);
}
