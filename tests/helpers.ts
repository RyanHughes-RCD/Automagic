import { Fight } from '../src/sim/fight';
import { kitWith } from '../src/sim/loadout';
import { getEnemy } from '../src/sim/content';
import type { Unit, Vec } from '../src/sim/types';

/** A fight with chosen enemy positions, for testing one rule at a time. */
export function arena(weapon: string, wizardAt: Vec, enemiesAt: Vec[], startHpShare = 1) {
  const fight = new Fight({ seed: 1, kit: kitWith(weapon), startHpShare });
  fight.units.length = 1;
  fight.wizard.pos = fight.wizard.from = wizardAt;
  const foes: Unit[] = enemiesAt.map((at) => fight.addEnemy(getEnemy('thornling'), at));
  // No surprise critical hits unless a test asks for them.
  fight.loadout.stats.critChance = 0;
  return { fight, wizard: fight.wizard, foes };
}
export const at = (x: number, y: number): Vec => ({ x, y });
export const run = (fight: Fight, ticks: number) => { for (let i = 0; i < ticks; i++) fight.tick(); };
