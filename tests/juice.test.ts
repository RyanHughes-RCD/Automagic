import { describe, expect, it } from 'vitest';
import commentary from '../data/commentary.json';
import { newSave } from '../src/game/state';
import { parseSave } from '../src/game/storage';
import { careful } from '../src/sim/autopath';
import { Fight } from '../src/sim/fight';
import { kitWith } from '../src/sim/loadout';
import { Run } from '../src/sim/run';
import { Commentary } from '../src/ui/commentary';

const play = (watch: boolean) => {
  const fight = new Fight({ seed: 5, kit: kitWith() });
  const talk = new Commentary(fight), lines: { t: number; line: string }[] = [];
  while (!fight.outcome) { fight.tick(); const line = watch ? talk.next() : null; if (line) lines.push({ t: fight.now, line }); }
  return { fight, lines };
};

describe('commentary', () => {
  it('never changes the fight, and leaves a gap between lines', () => {
    const a = play(true), b = play(false);
    expect(a.fight.events).toEqual(b.fight.events);
    expect(a.lines.length).toBeGreaterThan(0);
    a.lines.slice(1).forEach((l, i) => expect(l.t - a.lines[i].t).toBeGreaterThanOrEqual(commentary.cooldownSeconds * 1000));
  });
});

describe('auto-path', () => {
  it.each(['safe', 'rich'] as const)('%s always picks a real door, and repeats itself', (mode) => {
    const go = () => {
      const run = new Run({ seed: 11, kit: kitWith(), map: 'forest' }), picks: number[] = [];
      while (run.phase !== 'dead' && run.phase !== 'extracted') {
        if (run.phase === 'fight') run.finishFight();
        else if (run.phase === 'gate') run.choose('extract');
        else { const door = careful(run, mode); expect(run.doors[door]).toBeDefined(); picks.push(door); run.choose({ door }); }
      }
      return [picks, run.log];
    };
    expect(go()).toEqual(go());
  });
});

describe('settings and recap', () => {
  it('gives saves from before settings existed the defaults', () => {
    const { settings, ...old } = newSave(3);
    expect(parseSave(JSON.stringify(old)).settings).toEqual(settings);
  });
  it('records a last blow at least as big as the HP it took', () => {
    for (let seed = 1; seed < 40; seed++) {
      const run = new Run({ seed, kit: kitWith(), map: 'forest', difficulty: 'hard' });
      while (run.phase !== 'dead' && run.phase !== 'extracted') { if (run.phase === 'fight') run.finishFight(); else run.choose(run.phase === 'gate' ? 'push' : { door: 0 }); }
      if (run.phase === 'dead' && run.lastBlow) { expect(run.lastBlow.damage).toBeGreaterThanOrEqual(run.lastBlow.hp); return; }
    }
    throw new Error('nobody died');
  });
});
