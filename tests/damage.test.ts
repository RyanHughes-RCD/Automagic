import { describe, expect, it } from 'vitest';
import { resolveDamage } from '../src/sim/damage';
import { arena, at } from './helpers';

const base = { base: 20, critMultiplier: 1, bonusMultiplier: 1, armour: 0, shield: 0, hp: 100 };

describe('order of damage', () => {
  it('goes critical hit, bonuses, armour, shield, then HP', () => {
    const r = resolveDamage({ ...base, critMultiplier: 1.5, bonusMultiplier: 1.2, armour: 100, shield: 8 });
    expect(r.afterCrit).toBeCloseTo(30);
    expect(r.afterBonus).toBeCloseTo(36);
    expect(r.afterArmour).toBeCloseTo(18);
    expect(r.absorbed).toBeCloseTo(8);
    expect(r.hpLost).toBeCloseTo(10);
  });
  it('applies armour before the shield, so armour makes shields last longer', () => {
    // Shield first would leave (20 - 10) / 2 = 5 HP lost.
    expect(resolveDamage({ ...base, armour: 100, shield: 10 }).hpLost).toBe(0);
  });
  it('never removes more HP than the target has', () => {
    expect(resolveDamage({ ...base, hp: 3 }).hpLost).toBe(3);
  });
});

describe('armour', () => {
  it.each([[0, 20], [25, 16], [60, 12.5], [100, 10]])('%i armour turns 20 damage into %f', (armour, expected) => {
    expect(resolveDamage({ ...base, armour }).hpLost).toBeCloseTo(expected);
  });
  it('still helps against a 2-damage hit', () => {
    const { fight, wizard, foes } = arena('apprentice-wand', at(3, 8), [at(3, 7)]);
    fight.hit(foes[0], wizard, foes[0].damage, 'basic');
    expect(wizard.maxHp - wizard.hp).toBeCloseTo(2 / 1.05);
  });
});

describe('shields', () => {
  it('absorb damage before HP and spill the rest', () => {
    const { fight, wizard, foes } = arena('apprentice-wand', at(3, 8), [at(3, 7)]);
    wizard.armour = 0;
    fight.addShield(wizard, 10);
    fight.hit(foes[0], wizard, 6, 'basic');
    expect([wizard.shield, wizard.hp]).toEqual([4, 105]);
    fight.hit(foes[0], wizard, 6, 'basic');
    expect([wizard.shield, wizard.hp]).toEqual([0, 103]);
  });
  it('add up to at most half of Max HP', () => {
    const { fight, wizard } = arena('apprentice-wand', at(3, 8), [at(3, 0)]);
    for (let i = 0; i < 10; i++) fight.addShield(wizard, 10);
    expect(wizard.shield).toBe(52.5);
  });
});

describe('critical hits', () => {
  it('deal 150% for the wizard, and never happen for enemies', () => {
    const { fight, wizard, foes } = arena('apprentice-wand', at(3, 8), [at(3, 7)]);
    fight.loadout.stats.critChance = 100;
    fight.hit(wizard, foes[0], 10, 'basic');
    expect(foes[0].hp).toBe(25);
    fight.hit(foes[0], wizard, 2.1, 'basic');
    expect(wizard.hp).toBeCloseTo(103);
  });
});

it('enemies gain 10% damage a second after 60 seconds', () => {
  const { fight } = arena('apprentice-wand', at(3, 8), [at(3, 0)]);
  for (const [seconds, expected] of [[60, 1], [61, 1.1], [70, 2]]) {
    fight.now = seconds * 1000;
    expect(fight.stalemateMultiplier()).toBeCloseTo(expected);
  }
});
