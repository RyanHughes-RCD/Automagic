import { describe, expect, it } from 'vitest';
import { getSpell, getSummon } from '../src/sim/content';
import { castSpell } from '../src/sim/spells';
import { spellReady } from '../src/sim/wizard';
import { distance } from '../src/sim/grid';
import { arena, at, run } from './helpers';

describe('stun', () => {
  it('stops movement and attacks, then grants 2 s of immunity', () => {
    const { fight, wizard, foes } = arena('storm-rod', at(3, 8), [at(3, 7)]);
    fight.wizard.nextAttack = Infinity;
    fight.wizard.nextStep = Infinity;
    expect(fight.stun(foes[0], 1)).toBe(true);
    run(fight, 9);
    expect(wizard.hp).toBe(wizard.maxHp);
    run(fight, 1);
    expect(wizard.hp).toBeLessThan(wizard.maxHp);
    expect(fight.stun(foes[0], 1)).toBe(false);
    fight.now = 2900;
    expect(fight.stun(foes[0], 1)).toBe(false);
    fight.now = 3000;
    expect(fight.stun(foes[0], 1)).toBe(true);
  });
  it('Static Field hits adjacent enemies only, and needs two', () => {
    const { fight, foes } = arena('storm-rod', at(3, 7), [at(3, 6), at(2, 7), at(3, 4)]);
    const spell = getSpell('static-field');
    expect(spellReady(fight, spell)).toBe(true);
    castSpell(fight, spell, foes[0]);
    expect(foes.map((f) => fight.isStunned(f))).toEqual([true, true, false]);
    foes[1].alive = false;
    expect(spellReady(fight, spell)).toBe(false);
  });
});

describe('push', () => {
  it('moves an enemy 2 tiles straight back', () => {
    const { fight, foes } = arena('apprentice-wand', at(3, 8), [at(3, 7)]);
    castSpell(fight, getSpell('push'), foes[0]);
    expect(foes[0].pos).toEqual(at(3, 5));
    expect(foes[0].hp).toBe(40);
  });
  it('deals 50% of Power on hitting a wall', () => {
    const { fight, foes } = arena('apprentice-wand', at(5, 8), [at(6, 8)]);
    castSpell(fight, getSpell('push'), foes[0]);
    expect([foes[0].pos, foes[0].hp]).toEqual([at(6, 8), 35]);
  });
  it('stops at another unit and deals 50% of Power', () => {
    const { fight, foes } = arena('apprentice-wand', at(3, 8), [at(3, 7), at(3, 5)]);
    castSpell(fight, getSpell('push'), foes[0]);
    expect([foes[0].pos, foes[0].hp, foes[1].hp]).toEqual([at(3, 6), 35, 40]);
  });
});

describe('spells', () => {
  it('Chain Lightning hits three enemies once each, within 2 tiles of each other', () => {
    const { fight, foes } = arena('storm-rod', at(3, 8), [at(3, 5), at(3, 4), at(4, 3), at(0, 0)]);
    castSpell(fight, getSpell('chain-lightning'), foes[0]);
    expect(foes.map((f) => f.hp)).toEqual([21, 21, 21, 40]);
  });
  it('Rune Strike damages and shields', () => {
    const { fight, wizard, foes } = arena('runed-spellsword', at(3, 8), [at(3, 7)]);
    castSpell(fight, getSpell('rune-strike'), foes[0]);
    expect([foes[0].hp, wizard.shield, fight.mana]).toEqual([24, 10, 75]);
  });
  it('Cleave needs 20 shield, then spends it all as damage', () => {
    const { fight, wizard, foes } = arena('runed-spellsword', at(3, 7), [at(3, 6), at(2, 7), at(3, 5)]);
    const cleave = getSpell('cleave');
    fight.addShield(wizard, 19);
    expect(spellReady(fight, cleave)).toBe(false);
    fight.addShield(wizard, 1);
    expect(spellReady(fight, cleave)).toBe(true);
    castSpell(fight, cleave, foes[0]);
    expect(foes.map((f) => f.hp)).toEqual([5, 5, 40]);
    expect(wizard.shield).toBe(0);
  });
  it('a basic attack restores 6 mana and a spell takes its place', () => {
    const { fight, foes } = arena('apprentice-wand', at(3, 8), [at(3, 5)]);
    fight.mana = 0;
    fight.basicAttack(fight.wizard, foes[0]);
    expect([fight.mana, foes[0].hp]).toEqual([6, 30]);
    expect(fight.canAttack(fight.wizard)).toBe(false);
  });
});

describe('summons', () => {
  it('stop at three skeletons, scaled by Summon Power', () => {
    const { fight, wizard } = arena('necromancers-skull', at(3, 8), [at(3, 0)]);
    const raise = getSpell('raise-skeleton');
    for (let i = 0; i < 3; i++) { fight.mana = 100; expect(spellReady(fight, raise)).toBe(true); castSpell(fight, raise, null); }
    fight.mana = 100;
    expect(spellReady(fight, raise)).toBe(false);
    const skeleton = fight.summonsAlive()[0];
    expect(skeleton.hp).toBeCloseTo(20 * 1.17);
    expect(skeleton.damage).toBeCloseTo(4 * 1.17);
    expect(distance(skeleton.pos, wizard.pos)).toBe(1);
  });
  it('Corpse Burst spends the weakest skeleton that has two enemies beside it', () => {
    const { fight, foes } = arena('necromancers-skull', at(3, 8), [at(3, 3), at(2, 4)]);
    const near = fight.addSummon(getSummon('skeleton'), at(3, 4));
    const far = fight.addSummon(getSummon('skeleton'), at(6, 8));
    far.hp = 1;
    castSpell(fight, getSpell('corpse-burst'), null);
    expect([near.alive, far.alive]).toEqual([false, true]);
    expect(foes.map((f) => f.hp)).toEqual([25, 25]);
  });
});

describe('timing', () => {
  it('a 0.35 s step averages out exactly on 0.1 s ticks', () => {
    const { fight, foes } = arena('apprentice-wand', at(3, 8), [at(3, 0)]);
    fight.wizard.nextAttack = fight.wizard.nextStep = Infinity;
    run(fight, 23); // steps are due at 0.1, 0.45, 0.8, 1.15, 1.5, 1.85 and 2.2 s
    expect(foes[0].pos).toEqual(at(3, 7));
    expect(fight.events.filter((e) => e.type === 'step').map((e) => e.t)).toEqual([100, 500, 800, 1200, 1500, 1900, 2200]);
  });
  it('two units never share a tile', () => {
    for (const weapon of ['necromancers-skull', 'apprentice-wand']) {
      const { fight } = arena(weapon, at(3, 8), [at(3, 0), at(2, 0), at(4, 0), at(3, 1), at(1, 1)]);
      for (let i = 0; i < 400 && !fight.outcome; i++) {
        fight.tick();
        const tiles = fight.units.filter((u) => u.alive).map((u) => `${u.pos.x},${u.pos.y}`);
        expect(new Set(tiles).size).toBe(tiles.length);
      }
    }
  });
});
