import { describe, expect, it } from 'vitest';
import { kits } from '../src/sim/content';
import { runFight } from '../src/sim/fight';
import { kitWith } from '../src/sim/loadout';

describe.each(kits.weapons)('%s', (weapon) => {
  it('gives an identical fight for an identical seed', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const config = { seed, kit: kitWith(weapon), startHpShare: 0.35 };
      expect(runFight(config)).toEqual(runFight(config));
    }
  });
  it('gives different fights for different seeds', () => {
    const logs = new Set(Array.from({ length: 20 }, (_, seed) => JSON.stringify(runFight({ seed, kit: kitWith(weapon) }).events)));
    expect(logs.size).toBeGreaterThan(5);
  });
});

it('does not depend on fights run in between', () => {
  const config = { seed: 7, kit: kitWith('storm-rod') };
  const first = runFight(config);
  for (const weapon of kits.weapons) runFight({ seed: 99, kit: kitWith(weapon) });
  expect(runFight(config)).toEqual(first);
});

it('makes the four weapons fight differently', () => {
  const seconds = kits.weapons.map((w) => runFight({ seed: 1, kit: kitWith(w) }).result.seconds);
  expect(new Set(seconds).size).toBe(kits.weapons.length);
});
