import { describe, expect, it } from 'vitest';
import { kits } from '../src/sim/content';
import { Fight } from '../src/sim/fight';
import { kitWith } from '../src/sim/loadout';
import { Run } from '../src/sim/run';
import { playRun } from '../tools/run-report';
import { arena, at, run as ticks } from './helpers';
import { castSpell } from '../src/sim/spells';
import { getEnemy, getSpell } from '../src/sim/content';
import { Terrain } from '../src/sim/terrain';

const summary = (r: Run) => ({ log: r.log, loot: r.loot, carry: r.carry, phase: r.phase, killedBy: r.killedBy });

describe('runs', () => {
  it('replay exactly from a seed, a kit and the choices', () => {
    for (const weapon of kits.weapons) for (let seed = 1; seed <= 6; seed++) {
      const first = playRun(kitWith(weapon), seed, 'random');
      const again = Run.replay(first.config, first.choices);
      again.finishFight();
      expect(summary(again)).toEqual(summary(first));
    }
  });
  it('carry HP between rooms and never refill it for free', () => {
    const r = playRun(kitWith('storm-rod'), 3, 'random');
    r.log.slice(1).forEach((room, i) => {
      if (room.kind !== 'heal') expect(room.hpBefore).toBeLessThanOrEqual(r.log[i].hpAfter + 1e-9);
    });
  });
  it('put a gate after rooms 4 and 8 and the boss in room 12', () => {
    for (let seed = 1; seed <= 15; seed++) {
      const r = new Run({ seed, kit: kitWith('apprentice-wand'), map: 'forest' });
      const gates: number[] = [];
      while (r.cleared < 12) {
        if (r.phase === 'gate') { gates.push(r.cleared); r.choose('push'); continue; }
        expect(r.doors.length).toBe(r.cleared === 11 ? 1 : r.doors.length);
        expect(r.doors.some((d) => d.kind === 'boss')).toBe(r.cleared === 11);
        r.choose({ door: 0 });
        // Win every fight, so the whole map gets checked.
        if (r.fight) { r.fight.enemies().forEach((e) => { e.behaviour = null; r.fight!.kill(e, 'test'); }); r.finishFight(); }
      }
      expect([gates, r.phase, r.atBoss]).toEqual([[4, 8], 'gate', true]);
      r.choose('extract');
      expect(r.phase).toBe('extracted');
    }
  });
  it('leave no route with fewer than two fights', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const { stretch } = new Run({ seed, kit: kitWith('apprentice-wand'), map: 'forest' });
      const forced = stretch.filter((doors) => doors.every((d) => d.kind === 'combat' || d.kind === 'elite'));
      expect(forced.length).toBeGreaterThanOrEqual(2);
      for (const doors of stretch) expect([2, 3]).toContain(doors.length);
    }
  });
});

describe('terrain', () => {
  const withRows = (fight: Fight, rows: string[]) => { (fight as { terrain: Terrain }).terrain = new Terrain(rows); };
  const open = () => Array.from({ length: 9 }, () => '.......');
  it('a pit kills an ordinary enemy pushed into it, and counts as a win', () => {
    const { fight, foes } = arena('apprentice-wand', at(3, 8), [at(3, 7)]);
    const rows = open(); rows[5] = '...O...';
    withRows(fight, rows);
    castSpell(fight, getSpell('push'), foes[0]);
    expect([foes[0].alive, fight.outcome]).toEqual([false, 'win']);
  });
  it('an elite loses 40% of its maximum HP and climbs out', () => {
    const { fight } = arena('apprentice-wand', at(3, 8), []);
    const elite = fight.addEnemy(getEnemy('thornling'), at(3, 7), true);
    const rows = open(); rows[6] = '...O...';
    withRows(fight, rows);
    castSpell(fight, getSpell('push'), elite);
    expect(elite.hp).toBeCloseTo(104 * 0.6);
    expect(elite.pos).toEqual(at(3, 7));
  });
  it('bosses cannot be pushed, and stuns last half as long', () => {
    const { fight } = arena('apprentice-wand', at(3, 8), []);
    const boss = fight.addEnemy(getEnemy('elder-stag'), at(3, 7));
    fight.push(boss, 2);
    expect(boss.pos).toEqual(at(3, 7));
    fight.stun(boss, 1);
    expect(boss.stunnedUntil).toBe(500);
  });
  it('spikes hurt whoever stands on them once per rise', () => {
    const { fight, foes } = arena('apprentice-wand', at(3, 8), [at(0, 0)]);
    const rows = open(); rows[0] = '^......';
    withRows(fight, rows);
    for (const u of [fight.wizard, foes[0]]) u.nextAttack = u.nextStep = Infinity;
    ticks(fight, 24);
    expect(foes[0].hp).toBe(40);
    ticks(fight, 10);
    expect(foes[0].hp).toBe(28);
    ticks(fight, 35);
    expect(foes[0].hp).toBe(16);
  });
  it('pillars block shots, and only when in the way', () => {
    const rows = open(); rows[4] = '...#...';
    const t = new Terrain(rows);
    expect(t.clearShot(at(3, 6), at(3, 2))).toBe(false);
    expect(t.clearShot(at(1, 6), at(1, 2))).toBe(true);
    expect(t.clearShot(at(3, 2), at(3, 6))).toBe(t.clearShot(at(3, 6), at(3, 2)));
  });
  it('poison ignores shields', () => {
    const { fight, wizard } = arena('apprentice-wand', at(3, 8), [at(0, 0)]);
    wizard.armour = 0;
    fight.addShield(wizard, 20);
    fight.wizard.nextAttack = Infinity;
    fight.poison(wizard, 2);
    fight.units[1].nextStep = Infinity;
    ticks(fight, 60);
    expect([wizard.shield, wizard.maxHp - wizard.hp]).toEqual([20, 8]);
  });
  it('a stun cancels the Stag’s charge', () => {
    const { fight } = arena('storm-rod', at(3, 8), []);
    const stag = fight.addEnemy(getEnemy('elder-stag'), at(3, 2));
    fight.wizard.nextAttack = fight.wizard.nextStep = Infinity;
    stag.attacksMade = 4;
    ticks(fight, 1);
    expect(stag.windup).not.toBeNull();
    fight.stun(stag, 1);
    expect(stag.windup).toBeNull();
    expect(fight.wizard.hp).toBe(fight.wizard.maxHp);
  });
});

describe('iterations and contracts', () => {
  const strong = () => { const kit = kitWith('runed-spellsword'); kit.weapon.bonuses = [{ stat: 'power', value: 500 }, { stat: 'maxHp', value: 90000 }]; return kit; };
  const play = (r: Run, stop: (r: Run) => boolean) => {
    while (!stop(r)) { if (r.phase === 'fight') r.finishFight(); else if (r.phase === 'gate') r.choose('push'); else r.choose({ door: 0 }); }
    return r;
  };
  it('adds a new modifier each time a boss is passed', () => {
    const r = play(new Run({ seed: 4, kit: strong(), map: 'forest' }), (x) => x.cleared === 24 && x.phase === 'gate');
    expect([r.modifiers.length, r.bossesBeaten, r.iteration]).toEqual([1, 2, 2]);
    r.choose('push');
    expect([new Set(r.modifiers).size, r.iteration, r.nextModifier]).toEqual([2, 3, null]);
  });
  it('makes iteration 2 enemies stronger', () => {
    const r = play(new Run({ seed: 4, kit: strong(), map: 'forest' }), (x) => x.cleared >= 12 && x.phase === 'fight');
    expect(r.fight!.threat).toEqual({ hp: 1.35, damage: 1.25 });
  });
  it('keeps gates shut until the contract is met', () => {
    const r = play(new Run({ seed: 4, kit: strong(), map: 'forest', contract: 2 }), (x) => x.phase === 'gate');
    expect([r.cleared, r.contractBonus]).toEqual([24, 0.6]);
    play((r.choose('push'), r), (x) => x.phase === 'gate');
    expect(r.cleared).toBe(36);
    expect(r.contractBonus).toBeCloseTo(0.8);
  });
  it.each([['easy', 4], ['medium', 5], ['hard', 6]] as const)('%s has %i rooms in a stretch', (difficulty, rooms) => {
    const r = play(new Run({ seed: 4, kit: strong(), map: 'forest', difficulty }), (x) => x.phase === 'gate');
    expect(r.cleared).toBe(rooms);
  });
});
