import { describe, expect, it } from 'vitest';
import { kits } from '../src/sim/content';
import { runFight } from '../src/sim/fight';
import { kitWith } from '../src/sim/loadout';
import { checkHealthPotions } from '../src/sim/potions';
import { arena, at } from './helpers';

function setup(hp: number) {
  const a = arena('apprentice-wand', at(3, 8), [at(3, 7)]);
  a.wizard.armour = 0;
  a.wizard.hp = hp;
  return { ...a, strike: (damage: number) => a.fight.hit(a.foes[0], a.wizard, damage, 'basic') };
}
const drinks = (fight: { events: { type: string }[] }) => fight.events.filter((e) => e.type === 'potion').length;

describe('Minor Health Potion', () => {
  it('waits while HP is above 30%', () => {
    const { fight, wizard, strike } = setup(40);
    strike(8); // 32 of 105 is 30.5%
    expect([wizard.hp, drinks(fight)]).toEqual([32, 0]);
  });
  it('fires at exactly 30% and heals 30', () => {
    const { fight, wizard, strike } = setup(41.5);
    strike(10); // 31.5 of 105 is exactly 30%
    expect([wizard.hp, drinks(fight)]).toEqual([61.5, 1]);
  });
  it('fires after surviving a hit on 1 HP', () => {
    const { wizard, strike } = setup(11);
    strike(10);
    expect(wizard.hp).toBe(31);
  });
  it('never fires at 0 HP', () => {
    const { fight, wizard, strike } = setup(36.75);
    strike(36.75);
    expect([wizard.hp, wizard.alive, fight.outcome, drinks(fight)]).toEqual([0, false, 'loss', 0]);
    checkHealthPotions(fight);
    expect([wizard.hp, drinks(fight), fight.belt[0].charges]).toEqual([0, 0, 1]);
  });
  it('never fires on an overkill hit', () => {
    const { fight, strike } = setup(5);
    strike(999);
    expect([fight.outcome, drinks(fight)]).toEqual(['loss', 0]);
  });
  it('has one charge', () => {
    const { fight, wizard, strike } = setup(20);
    strike(1);
    fight.now += 10_000;
    wizard.hp = 20;
    strike(1);
    expect([wizard.hp, drinks(fight)]).toEqual([19, 1]);
  });
  it('shares a 3-second cooldown with a second potion', () => {
    const { fight, wizard, strike } = setup(20);
    fight.belt.push({ ...fight.belt[0] });
    strike(1);
    wizard.hp = 20;
    strike(1);
    expect(drinks(fight)).toBe(1);
    fight.now += 3000;
    strike(1);
    expect(drinks(fight)).toBe(2);
  });
});

it('no potion follows the wizard’s death in any real fight', () => {
  let deaths = 0;
  for (const weapon of kits.weapons) for (let seed = 1; seed <= 50; seed++) {
    const { events, result } = runFight({ seed, kit: kitWith(weapon), startHpShare: 0.01 });
    if (result.won) continue;
    deaths++;
    const died = events.findIndex((e) => e.type === 'death' && e.unit === 0);
    expect(events.slice(died).some((e) => e.type === 'potion')).toBe(false);
    expect(result.endHp).toBe(0);
  }
  expect(deaths).toBeGreaterThan(20);
});
