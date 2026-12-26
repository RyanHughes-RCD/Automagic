import { describe, expect, it } from 'vitest';
import { Game, newSave, SHELF_SLOTS, type Save } from '../src/game/state';
import { parseSave } from '../src/game/storage';
import { getItem, lootRules, RARITIES } from '../src/sim/content';
import { makeGear, rollDrops, rollRarity } from '../src/sim/loot';
import { Rng } from '../src/sim/rng';
import type { Run } from '../src/sim/run';

const FOREST = { map: 'forest', difficulty: 'easy', contract: 0 } as const;
const copy = (save: Save): Save => JSON.parse(JSON.stringify(save));
/** Plays until a gate or the end, always through the first door. */
function advance(game: Game, run: Run) {
  while (run.phase === 'doors' || run.phase === 'fight') {
    if (run.phase === 'fight') run.finishFight(); else run.choose({ door: 0 });
    game.saveRun();
  }
}
function withGear(luck = 1, count = 3) {
  const game = new Game(newSave(luck));
  const rng = new Rng(luck);
  for (let i = 0; i < count; i++) game.save.gear.push({ ...makeGear(rng, (['weapon', 'armour', 'ring'] as const)[i % 3], 'exotic'), uid: 100 + i });
  return game;
}

describe('drops', () => {
  it('follows the doc’s odds', () => {
    const rng = new Rng(5), counts: Record<string, number> = {};
    for (let i = 0; i < 20_000; i++) { const r = rollRarity(rng, lootRules.rarityOdds.elite, 0); counts[r] = (counts[r] ?? 0) + 1; }
    expect(counts.common).toBeUndefined();
    expect(counts.uncommon / 20_000).toBeCloseTo(0.72, 1);
  });
  it('bumps exactly one tier, and never past Celestial', () => {
    expect(rollRarity(new Rng(1), [1, 0, 0, 0, 0, 0], 1)).toBe('uncommon');
    expect(rollRarity(new Rng(1), [0, 0, 0, 0, 0, 1], 1)).toBe('celestial');
  });
  it('respects rarity floors, bonus counts and starter items', () => {
    const rng = new Rng(9);
    for (const [tier, rarity] of RARITIES.entries()) for (let i = 0; i < 200; i++) {
      const gear = makeGear(rng, 'armour', rarity), item = getItem(gear.item);
      expect(RARITIES.indexOf(item.from)).toBeLessThanOrEqual(tier);
      expect(item.starter).toBeUndefined();
      expect(gear.bonuses).toHaveLength([0, 1, 2, 3, 3, 4][tier]);
      expect(new Set(gear.bonuses.map((b) => b.stat)).size).toBe(gear.bonuses.length);
      expect(new Set(gear.effects).size).toBe([0, 0, 0, 0, 1, 2][tier]);
    }
  });
  it('always drops gear from elites, mimics and bosses', () => {
    for (const source of ['elite', 'mimic', 'boss'] as const) expect(rollDrops(new Rng(3), source, 0).gear).toHaveLength(1);
  });
});

describe('runs and the vault', () => {
  it('takes the worn kit and belt on death, and nothing else', () => {
    const game = withGear(1, 6);
    game.save.potions.push({ uid: 50, potion: 'triple-flask', charges: 3 }, { uid: 51, potion: 'mana-phial', charges: 2 });
    game.equip('weapon', 100); game.equip('ring', 102); game.setBelt(1, 50);
    const run = game.startRun(FOREST);
    run.loot.dust = 99;
    run.phase = 'dead';
    game.finishRun();
    expect(game.save.gear.map((g) => g.uid)).toEqual([101, 103, 104, 105]);
    expect(game.save.potions.map((p) => p.uid)).toEqual([51]);
    expect([game.save.worn, game.save.belt]).toEqual([{ weapon: null, armour: null, ring: null }, [null, null]]);
    expect([game.save.bank.dust, game.save.run]).toEqual([0, null]);
    expect(game.kit().weapon.item).toBe('apprentice-wand');
  });
  it('banks loot and used charges on extraction, then unpacks', () => {
    const game = withGear(1, 0);
    game.save.potions.push({ uid: 50, potion: 'triple-flask', charges: 3 });
    game.setBelt(1, 50);
    const run = game.startRun(FOREST);
    Object.assign(run.loot, { dust: 10, materials: { timber: 7, herbs: 6 }, gear: [makeGear(new Rng(2), 'ring', 'rare')] });
    run.carry.charges = [1, 1];
    run.phase = 'extracted';
    game.finishRun();
    expect(game.save.bank).toMatchObject({ dust: 10, timber: 7, herbs: 6, ore: 0 });
    expect(game.potion(50)!.charges).toBe(1);
    game.keepGear(0);
    expect([game.save.gear.length, game.save.gear[0].uid > 0, game.save.unpack!.gear.length]).toEqual([1, true, 0]);
  });
  it('can’t keep more than the vault or shelf holds', () => {
    const game = withGear(1, 12);
    game.save.unpack = { gear: [makeGear(new Rng(2), 'ring', 'rare')], potions: [{ uid: 0, potion: 'mana-phial', charges: 2 }] };
    for (let i = 0; i < SHELF_SLOTS; i++) game.save.potions.push({ uid: 200 + i, potion: 'mana-phial', charges: 2 });
    game.keepGear(0); game.keepPotion(0);
    expect([game.save.gear.length, game.save.potions.length, game.save.unpack.gear.length]).toEqual([12, SHELF_SLOTS, 1]);
  });
  it('pays a quarter of the craft cost for scrap, but not for locked items', () => {
    const game = withGear();
    game.toggleLock(100);
    game.scrap(100);
    expect(game.save.gear).toHaveLength(3);
    game.toggleLock(100);
    game.scrap(100);
    expect(game.save.bank).toMatchObject({ timber: 28, dust: 112, cores: 0 });
  });
  it('never puts one potion in both belt slots', () => {
    const game = withGear();
    game.save.potions.push({ uid: 50, potion: 'triple-flask', charges: 3 });
    game.setBelt(0, 50); game.setBelt(1, 50);
    expect([game.save.belt, game.belt().map((p) => p.potion)]).toEqual([[null, 50], ['minor-health', 'triple-flask']]);
  });
  it('opens contracts one iteration past the deepest boss', () => {
    const game = withGear();
    expect(game.maxContract('forest')).toBe(1);
    game.save.deepest.forest = 2;
    expect([game.maxContract('forest'), game.maxContract('mines')]).toEqual([3, 1]);
  });
});

describe('saves', () => {
  it('reopens an unfinished run at the same decision, after any step', () => {
    for (let luck = 1; luck <= 8; luck++) {
      const game = withGear(luck);
      game.equip('weapon', 100);
      const run = game.startRun(FOREST);
      for (let i = 0; i < 9 && run.phase !== 'dead'; i++) {
        if (run.phase === 'fight') run.finishFight(); else if (run.phase === 'gate') run.choose('push'); else run.choose({ door: 0 });
        game.saveRun();
        const again = new Game(parseSave(JSON.stringify(game.save)));
        expect(again.notice).toBeNull();
        expect([again.run!.phase, again.run!.cleared, again.run!.carry, again.run!.loot, again.run!.stretch]).toEqual([run.phase, run.cleared, run.carry, run.loot, run.stretch]);
      }
    }
  });
  it('can’t undo a loss by closing the app mid-fight', () => {
    const game = withGear(3, 0);
    const run = game.startRun({ ...FOREST, difficulty: 'hard' });
    while (run.phase !== 'dead') {
      const before = copy(game.save);
      if (run.phase === 'fight') {
        const again = new Game(before).run!;
        again.finishFight(); run.finishFight();
        expect([again.phase, again.carry.hp]).toEqual([run.phase, run.carry.hp]);
      } else run.choose(run.phase === 'gate' ? 'push' : { door: 0 });
      game.saveRun();
    }
    expect(new Game(copy(game.save)).run!.phase).toBe('dead');
  });
  it('gives the kit back if an update changed a run in progress', () => {
    const game = withGear();
    game.equip('weapon', 100);
    advance(game, game.startRun(FOREST));
    game.save.run!.check.hp += 1;
    const again = new Game(copy(game.save));
    expect([again.run, again.save.gear.length, again.save.worn.weapon]).toEqual([null, 3, 100]);
    expect(again.notice).toBeTruthy();
  });
  it('never deals the same run twice', () => {
    const seeds = new Set<number>();
    const game = withGear();
    for (let i = 0; i < 20; i++) { const run = game.startRun(FOREST); seeds.add(run.config.seed); run.phase = 'dead'; game.finishRun(); }
    expect(seeds.size).toBe(20);
  });
  it('refuses saves it can’t read', () => {
    expect(() => parseSave('null')).toThrow();
    expect(() => parseSave('{}')).toThrow('isn’t');
    expect(() => parseSave('{"version":999}')).toThrow('newer');
    const save = newSave(1);
    save.gear.push({ uid: 1, item: 'nonsense', rarity: 'rare', bonuses: [], effects: [] });
    expect(() => parseSave(JSON.stringify(save))).toThrow('nonsense');
  });
});
