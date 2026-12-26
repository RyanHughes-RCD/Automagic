import { Fight, type FightConfig } from '../src/sim/fight';
import { kitWith, plainGear } from '../src/sim/loadout';
import { getEffect, getEnemy, getSpell } from '../src/sim/content';
import { castSpell } from '../src/sim/spells';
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

/** A fight with any gear, in the same bare arena. */
export function dressed(gear: { weapon?: string; armour?: string; ring?: string; effects?: string[] }, wizardAt: Vec, enemiesAt: Vec[], options: Partial<FightConfig> = {}) {
  const kit = kitWith(gear.weapon);
  if (gear.armour) kit.armour = plainGear(gear.armour);
  if (gear.ring) kit.ring = plainGear(gear.ring);
  for (const id of gear.effects ?? []) kit[getEffect(id).slot].effects.push(id);
  const fight = new Fight({ seed: 1, kit, ...options });
  fight.units.length = 1;
  fight.wizard.pos = fight.wizard.from = wizardAt;
  const foes = enemiesAt.map((spot) => fight.addEnemy(getEnemy('thornling'), spot));
  fight.loadout.stats.critChance = 0;
  const cast = (id: string, target: Unit | null = foes[0]) => castSpell(fight, getSpell(id), target);
  return { fight, wizard: fight.wizard, foes, cast };
}
