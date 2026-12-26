import { describe, expect, it } from 'vitest';
import { getEnemy, layouts, maps } from '../src/sim/content';
import { Fight, finish } from '../src/sim/fight';
import { kitWith } from '../src/sim/loadout';
import { DUMMY, yardReport } from '../src/sim/yard';
import { at, dressed, run } from './helpers';

const here = at(3, 8);
const withRock = (x: number, y: number, foes = [at(3, 4)]) => {
  const d = dressed({}, here, foes);
  d.fight.terrain['rows'][y] = d.fight.terrain['rows'][y].slice(0, x) + '*' + d.fight.terrain['rows'][y].slice(x + 1);
  return d;
};

it('has 12 room layouts and a boss arena on each map', () => {
  for (const map of maps) {
    const own = layouts.filter((l) => l.maps.includes(map.id));
    expect([own.filter((l) => l.kind === 'room').length, own.filter((l) => l.kind === 'boss').length]).toEqual([12, 1]);
  }
});

describe('unstable crystals', () => {
  it('explode when a shot crosses them, for 20 damage in 3x3', () => {
    const { fight, foes, wizard } = withRock(3, 5);
    fight.basicAttack(wizard, foes[0]);
    expect(foes[0].hp).toBe(40 - 10 - 20);
    expect(fight.terrain.at(at(3, 5))).toBe('.');
    expect(wizard.hp).toBe(wizard.maxHp);
  });
  it('hurt the wizard too, and set each other off', () => {
    const { fight, wizard } = withRock(3, 7);
    fight.terrain['rows'][6] = '...*...';
    fight.shatter(at(3, 6));
    expect(wizard.hp).toBeCloseTo(wizard.maxHp - 20 / 1.05);
    expect(fight.terrain.at(at(3, 7))).toBe('.');
  });
  it('explode when something is pushed into them', () => {
    const { fight, foes } = withRock(3, 5, [at(3, 6)]);
    fight.push(foes[0], 2);
    expect(foes[0].hp).toBe(40 - 20 - 5);
  });
  it('block movement but not shots', () => {
    const { fight, foes } = withRock(3, 5);
    expect([fight.isFree(at(3, 5)), fight.canHit(here, foes[0], 4)]).toEqual([false, true]);
  });
});

describe('Mines enemies', () => {
  it('Tunnellers can’t be hit until they surface beside the wizard at 2 s', () => {
    const { fight, wizard } = dressed({}, here, []);
    const mole = fight.addEnemy(getEnemy('tunneller'), at(0, 0));
    run(fight, 19);
    expect([mole.buried, mole.hp, fight.outcome]).toEqual([true, mole.maxHp, null]);
    run(fight, 1);
    expect([mole.buried, fight.gap(wizard.pos, mole)]).toEqual([false, 1]);
  });
  it('Crystal Shamans shield an ally on every third action', () => {
    const { fight, foes, wizard } = dressed({}, here, [at(0, 0)]);
    fight.addEnemy(getEnemy('crystal-shaman'), at(3, 5));
    foes[0].rootedUntil = Infinity; wizard.stunnedUntil = Infinity; wizard.hp = 1e6;
    run(fight, 65);
    expect(foes[0].shield).toBe(15);
  });
  it('the Deep Golem fills four tiles, sheds armour and slams', () => {
    const { fight, wizard } = dressed({}, here, []);
    const golem = fight.addEnemy(getEnemy('deep-golem'), at(3, 5));
    expect([at(3, 5), at(4, 5), at(3, 6), at(4, 6)].map((v) => fight.isOccupied(v))).toEqual([true, true, true, true]);
    expect(fight.gap(here, golem)).toBe(2);
    expect(fight.armourOf(golem)).toBe(80);
    golem.hp /= 2;
    expect(fight.armourOf(golem)).toBe(40);
    wizard.stunnedUntil = Infinity; wizard.hp = 1e6;
    run(fight, 150);
    expect(fight.events.some((e) => e.type === 'hit' && e.by === 'slam' && e.hpLost > 11)).toBe(true);
  });
  it('the Golem never overlaps a wall, pillar or unit', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const fight = new Fight({ seed, kit: kitWith('necromancers-skull'), room: { kind: 'boss', layout: 'golem-hall' } });
      const golem = fight.units.find((u) => u.defId === 'deep-golem')!;
      while (!fight.outcome) {
        fight.tick();
        if (!golem.alive) break;
        for (const t of fight.tilesOf(golem)) {
          expect(fight.terrain.walkable(t)).toBe(true);
          expect(fight.units.filter((u) => u.alive && u !== golem && fight.gap(t, u) === 0)).toEqual([]);
        }
      }
    }
  });
});

it('every room on every map ends, for every enemy mix', () => {
  for (const layout of layouts) for (let seed = 1; seed <= 6; seed++) {
    const fight = new Fight({ seed, kit: kitWith(), room: { kind: layout.kind === 'boss' ? 'boss' : seed % 3 ? 'combat' : 'elite', layout: layout.id }, difficulty: seed % 2 ? 'easy' : 'hard' });
    finish(fight);
    expect(fight.outcome).not.toBeNull();
  }
});

it('the yard measures damage, healing and mana', () => {
  const report = yardReport(kitWith('storm-rod'), DUMMY);
  expect(report.damagePerSecond).toBeGreaterThan(8);
  expect(report.healingPerKill).toBeNull();
  expect(report.secondsOfMana).toBeGreaterThan(1);
  expect(yardReport(kitWith(), 'thornling').healingPerKill).toBe(0);
});
