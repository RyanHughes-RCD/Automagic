import { describe, expect, it } from 'vitest';
import { Game, newSave } from '../src/game/state';
import { parseSave } from '../src/game/storage';
import { baseRules, branches, getSpell, lootRules, RARITIES, skillNodes } from '../src/sim/content';
import { finish } from '../src/sim/fight';
import { buildLoadout, kitWith } from '../src/sim/loadout';
import { at, dressed } from './helpers';

const rich = (points = 30) => {
  const game = new Game(newSave(7));
  Object.assign(game.save.bank, { timber: 9999, ore: 9999, crystal: 9999, herbs: 9999, dust: 9999, cores: 99 });
  game.save.xp.points = points;
  return game;
};

describe('skill tree', () => {
  it('has 60 nodes, a keystone in every branch and spells in each combat branch', () => {
    expect(skillNodes).toHaveLength(60);
    for (const b of branches) {
      const own = skillNodes.filter((n) => n.branch === b.id);
      expect(own.filter((n) => n.kind === 'keystone')).toHaveLength(1);
      if (b.id !== 'expedition') expect(own.filter((n) => n.spell).length).toBeGreaterThanOrEqual(2);
    }
    for (const n of skillNodes) if (n.spell) expect(getSpell(n.spell).style).toBeDefined();
  });
  it('opens a tier once the one before it is started, and never overspends', () => {
    const game = rich(2);
    game.learn('learn-fireball');
    expect(game.build.nodes).toEqual([]);
    game.learn('spark'); game.learn('learn-fireball'); game.learn('focus');
    expect([game.build.nodes, game.pointsLeft, game.canLearn('focus')]).toEqual([['spark', 'learn-fireball'], 0, 'no-points']);
  });
  it('matches the doc’s Overcharge example: 178 Max Mana gives +5 Power', () => {
    const kit = kitWith();
    kit.ring = { uid: 1, item: 'manaflow-ring', rarity: 'legendary', bonuses: [], effects: [] };
    kit.skills = ['clear-mind', 'wide-channel', 'still-waters', 'vast-reserves', 'overcharge'];
    const { stats } = buildLoadout(kit);
    expect([stats.maxMana, stats.power]).toEqual([178, 15]);
  });
  it('a learned spell adds 2 style points, and gear can overrule the weapon with it', () => {
    const kit = { ...kitWith('necromancers-skull'), learned: 'arcane-ward', skills: ['thick-skin', 'learn-arcane-ward'] };
    kit.armour = { ...kit.armour, item: 'runeplate', rarity: 'uncommon' }; kit.ring = { ...kit.ring, item: 'oakheart-band' };
    const loadout = buildLoadout(kit);
    expect([loadout.style, loadout.spells.length]).toEqual(['guardian', 3]);
  });
  it.each(skillNodes.map((n) => [n.id, n] as const))('%s survives a fight', (id, node) => {
    const kit = { ...kitWith('necromancers-skull'), skills: [id], learned: node.spell ?? null };
    const { fight } = dressed({}, at(3, 8), [at(3, 5), at(2, 5), at(4, 5)], { kit });
    finish(fight);
    expect(fight.outcome).toBe('win');
  });
  it('charges 20, 40, 60 for respecs across every build', () => {
    const game = rich(3);
    game.upgradeBuilding('grimoire');
    const start = game.save.bank.dust;
    for (const build of [0, 1, 0]) { game.pickBuild(build); game.learn('spark'); game.respec(); }
    expect([start - game.save.bank.dust, game.respecPrice, game.build.nodes]).toEqual([120, 80, []]);
  });
  it('keeps saved builds apart, each with every point', () => {
    const game = rich(3);
    game.pickBuild(1);
    expect(game.save.build).toBe(0);
    game.upgradeBuilding('grimoire');
    game.learn('spark'); game.pickBuild(1);
    expect(game.pointsLeft).toBe(3);
    game.pickBuild(0);
    expect(game.build.nodes).toEqual(['spark']);
  });
});

describe('XP at risk', () => {
  it('matches the doc: 80% on Medium becomes 32% after a death', () => {
    const game = rich(20);
    game.save.xp.bar = 50;
    const after = game.settleXp(30, true, 'medium');
    expect([game.barSize(), after.bar, after.lost]).toEqual([100, 32, 48].map((n) => expect.closeTo(n)));
  });
  it('banks a filled bar even if the wizard dies', () => {
    const game = rich(20);
    game.save.xp.bar = 90;
    const after = game.settleXp(20, true, 'hard');
    expect([after.points, after.bar]).toEqual([21, expect.closeTo(3)]);
  });
  it('pays 50 dust a bar once all 30 points are earned', () => {
    expect(rich(30).settleXp(250, false, 'easy')).toEqual({ bar: 50, points: 30, dust: 100, lost: 0 });
  });
});

describe('crafting', () => {
  it('prices, times and rolls once, hidden until opened', () => {
    const game = rich();
    game.startCraft('foundry', 'uncommon', 1000);
    expect(game.save.bank).toMatchObject({ timber: 9979, dust: 9974 });
    const rolled = JSON.stringify(game.save.crafts.foundry);
    expect(game.openCraft('foundry', 1000 + 20 * 60_000 - 1)).toBeNull();
    const reopened = new Game(parseSave(JSON.stringify(game.save)));
    expect(JSON.stringify(reopened.save.crafts.foundry)).toBe(rolled);
    const result = reopened.openCraft('foundry', 1000 + 20 * 60_000)!;
    expect([reopened.save.gear[0], reopened.save.crafts.foundry]).toEqual([result.gear, undefined]);
  });
  it('needs a level for each target, one craft at a time and a free slot', () => {
    const game = rich();
    expect(game.craftBlocked('forge', 'rare')).toBe('Upgrade the station first');
    game.upgradeStation('forge');
    expect(game.craftBlocked('forge', 'rare')).toBeNull();
    game.startCraft('forge', 'rare', 0);
    expect(game.craftBlocked('forge', 'rare')).toBe('This station is busy');
    for (let i = 0; i < 11; i++) game.save.gear.push({ uid: 100 + i, item: 'copper-band', rarity: 'common', bonuses: [], effects: [] });
    expect([game.freeSlots, game.craftBlocked('foundry', 'common')]).toEqual([0, 'The vault is full']);
    game.save.bank.herbs = 0;
    expect(game.craftBlocked('brewery', 'common')).toBe('Not enough materials');
  });
  it('shows odds that add up to 100%, with luck included', () => {
    const game = rich();
    for (let level = 1; level <= 5; level++) {
      for (const r of RARITIES) expect(game.craftOdds('foundry', r).reduce((a, b) => a + b)).toBeCloseTo(100);
      game.upgradeStation('foundry');
    }
    expect([game.bump('foundry'), game.nextStationCost('foundry'), game.targets('foundry')]).toEqual([0.12, null, RARITIES]);
    expect(game.craftOdds('foundry', 'celestial')[5]).toBeCloseTo(50 + 18 * 0.12);
  });
  it('refills used charges for herbs', () => {
    const game = rich();
    game.save.potions.push({ uid: 9, potion: 'triple-flask', charges: 1 });
    game.refill(9);
    expect([game.save.potions[0].charges, 9999 - game.save.bank.herbs]).toEqual([3, 20]);
  });
});

describe('buildings', () => {
  it('upgrade to the doc’s limits and stop', () => {
    const game = rich();
    Object.assign(game.save.bank, { cores: 999 });
    for (const b of baseRules.buildings) { expect(b.costs).toHaveLength(b.values.length - 1); for (let i = 0; i < 9; i++) game.upgradeBuilding(b.id); }
    expect([game.vaultSlots, game.hiddenShare, game.buildSlots]).toEqual([40, 0.1, 3]);
  });
  it('never spends what the player lacks', () => {
    const game = new Game(newSave(1));
    for (const b of baseRules.buildings) game.upgradeBuilding(b.id);
    for (const s of baseRules.stations) { game.upgradeStation(s.id); game.startCraft(s.id, 'common', 0); }
    expect([Object.values(game.save.bank), game.save.crafts]).toEqual([[0, 0, 0, 0, 0, 0], {}]);
  });
  it('gives scrap a quarter of each craft cost', () => {
    const game = rich();
    for (const r of RARITIES) expect(game.scrapValue('ring', r)).toEqual({ material: 'crystal', amount: Math.floor(lootRules.craft[r].material / 4), dust: Math.floor(lootRules.craft[r].dust / 4) });
  });
});
