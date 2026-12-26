import { describe, expect, it } from 'vitest';
import { bonusRules, effects, items, modifiers, sets, spells } from '../src/sim/content';
import { finish, runFight } from '../src/sim/fight';
import { buildLoadout, kitWith, plainGear } from '../src/sim/loadout';
import { conditionMet } from '../src/sim/spells';
import { at, dressed, run } from './helpers';

const far = at(3, 0), here = at(3, 8), beside = at(3, 7);

describe('loot table', () => {
  it('has 16 of each slot, 30 unique effects and 9 sets', () => {
    for (const slot of ['weapon', 'armour', 'ring']) expect(items.filter((i) => i.slot === slot)).toHaveLength(16);
    for (const slot of ['weapon', 'armour', 'ring']) expect(effects.filter((e) => e.slot === slot)).toHaveLength(10);
    expect(Object.keys(sets)).toHaveLength(9);
    for (const i of items) for (const tag of i.tags) expect(sets[tag]).toBeDefined();
  });
  it('gives every weapon two spells that exist', () => {
    const ids = new Set(spells.map((s) => s.id));
    for (const w of items.filter((i) => i.slot === 'weapon')) expect(w.spells!.filter((s) => ids.has(s))).toHaveLength(2);
  });
  it.each(items.map((i) => [i.id, i] as const))('%s finishes a fight', (_, item) => {
    const kit = kitWith();
    kit[item.slot] = plainGear(item.id);
    expect(runFight({ seed: 7, kit }).result.won).toBe(true);
  });
  it.each(effects.map((e) => [e.id, e] as const))('%s finishes a fight and replays the same', (_, effect) => {
    const kit = kitWith('storm-rod');
    kit[effect.slot].effects = [effect.id];
    expect(runFight({ seed: 3, kit })).toEqual(runFight({ seed: 3, kit }));
  });
});

describe('loadout', () => {
  it('adds random bonuses after rarity', () => {
    const kit = kitWith();
    kit.ring = { ...plainGear('manaflow-ring', 'legendary'), bonuses: [{ stat: 'power', value: 2 }] };
    const { stats } = buildLoadout(kit);
    expect([stats.maxMana, stats.power]).toEqual([138, 12]); // 25 x 1.5 = 37.5, rounded up, as in the doc
  });
  it('turns set bonuses on at two and three items', () => {
    const kit = kitWith('necromancers-skull');
    expect(buildLoadout(kit).stats.summonPower).toBe(117);
    kit.armour = plainGear('gravewoven-robe');
    expect(buildLoadout(kit).stats.summonPower).toBe(117 + 12 + 15);
    kit.ring = plainGear('ring-of-the-pact');
    const full = buildLoadout(kit);
    expect(full.stats.summonPower).toBe(117 + 12 + 12 + 15);
    expect(full.perks.some((p) => p.type === 'first-summon-free')).toBe(true);
  });
  it('applies Glass Pact to the whole of Max HP', () => {
    const kit = kitWith();
    kit.ring.effects = ['glass-pact'];
    expect(buildLoadout(kit).stats.maxHp).toBe(79); // 105 x 0.75
  });
  it('can’t roll a stat the wizard doesn’t have', () => {
    expect(Object.keys(bonusRules.rolls).sort()).toEqual(Object.keys(buildLoadout(kitWith()).stats).sort());
  });
});

describe('status effects', () => {
  it('burn ticks for 15% of Power a stack, ignores armour and stops', () => {
    const { fight, foes } = dressed({}, here, [far]);
    foes[0].armour = 500; foes[0].rootedUntil = Infinity;
    fight.burn(foes[0], 4);
    fight.mana = 0;
    fight.wizard.stunnedUntil = Infinity;
    run(fight, 60);
    expect(foes[0].hp).toBeCloseTo(40 - 4 * 4 * 1.5);
    expect(foes[0].burn).toBeNull();
  });
  it('burn stops at 10 stacks', () => {
    const { fight, foes } = dressed({}, here, [far]);
    fight.burn(foes[0], 7); fight.burn(foes[0], 7);
    expect(foes[0].burn!.stacks).toBe(10);
  });
  it('Combust deals all the burn that was left', () => {
    const { foes, cast, fight } = dressed({ weapon: 'ember-staff' }, here, [far]);
    foes[0].hp = foes[0].maxHp = 200;
    fight.burn(foes[0], 5);
    cast('combust');
    expect(200 - foes[0].hp).toBeCloseTo(5 * 0.15 * 12 * 4);
    expect(foes[0].burn).toBeNull();
  });
  it('the strongest slow applies, up to 60%', () => {
    const { fight, foes } = dressed({}, here, [far]);
    fight.slow(foes[0], 30); fight.slow(foes[0], 20);
    expect(foes[0].slow!.percent).toBe(30);
    fight.slow(foes[0], 90);
    expect(foes[0].slow!.percent).toBe(60);
  });
  it('bosses are slowed instead of frozen, and can’t be rooted', () => {
    const { fight, foes } = dressed({}, here, [far]);
    foes[0].boss = true;
    fight.stun(foes[0], 2, { frozen: true });
    fight.root(foes[0], 2);
    expect([fight.isStunned(foes[0]), foes[0].slow!.percent, foes[0].rootedUntil]).toEqual([false, 30, 0]);
  });
  it('root stops steps but not attacks', () => {
    const { fight, foes, wizard } = dressed({}, here, [beside, far]);
    foes.forEach((f) => fight.root(f, 3));
    wizard.stunnedUntil = Infinity;
    run(fight, 20);
    expect(foes.map((f) => f.pos)).toEqual([beside, far]);
    expect(wizard.hp).toBeLessThan(wizard.maxHp);
  });
  it('Contagion doubles one poison twice at most', () => {
    const { fight, foes, cast } = dressed({ weapon: 'plaguebearers-censer' }, here, [far, at(2, 0)]);
    foes.forEach((f) => fight.poison(f, 2, true));
    cast('contagion', null); cast('contagion', null); cast('contagion', null);
    expect(foes[0].poison!.damagePerSecond).toBe(8);
  });
});

describe('perks', () => {
  it('Cloak of the Undying saves the wizard once a run', () => {
    const { fight, wizard, foes } = dressed({ armour: 'cloak-of-the-undying' }, here, [beside]);
    fight.belt.length = 0;
    fight.hit(foes[0], wizard, 9999, 'basic');
    expect([wizard.hp, fight.outcome, fight.carry().undyingUsed]).toEqual([1, null, true]);
    fight.hit(foes[0], wizard, 9999, 'basic');
    expect(fight.outcome).toBe('loss');
  });
  it('lets a potion follow the Undying save', () => {
    const { fight, wizard, foes } = dressed({ armour: 'cloak-of-the-undying' }, here, [beside]);
    fight.hit(foes[0], wizard, 9999, 'basic');
    expect(wizard.hp).toBe(31);
  });
  it('Echo Ring doubles every fourth spell', () => {
    const { fight, foes, cast } = dressed({ ring: 'echo-ring' }, here, [far]);
    foes[0].hp = 9999;
    for (let i = 0; i < 4; i++) cast('magic-bolt');
    expect(fight.events.filter((e) => e.type === 'cast')).toHaveLength(5);
  });
  it('Quick Fingers makes only the first spell free', () => {
    const { fight, cast, foes } = dressed({ ring: 'ring-of-quick-fingers' }, here, [far]);
    foes[0].hp = 9999;
    cast('magic-bolt');
    expect(fight.mana).toBe(100);
    cast('magic-bolt');
    expect(fight.mana).toBe(85);
  });
  it('Bloodstone Ring turns extra healing into a shield', () => {
    const { fight, wizard } = dressed({ ring: 'bloodstone-ring' }, here, [far]);
    wizard.hp = wizard.maxHp - 5;
    fight.heal(20, 'test'); // x 1.12 = 22.4
    expect([wizard.hp, wizard.shield]).toEqual([wizard.maxHp, expect.closeTo(17.4)]);
  });
  it('Ring of the Pact passes a fifth of each hit to a summon', () => {
    const { fight, wizard, foes } = dressed({ weapon: 'necromancers-skull', ring: 'ring-of-the-pact' }, here, [beside]);
    wizard.armour = 0;
    fight.gainMana(100);
    fight.addSummon({ id: 'skeleton', name: 'Skeleton', hp: 50, powerShare: 0, attackSeconds: 9, stepSeconds: 9, range: 1, armour: 0, art: '' }, at(0, 8));
    const before = wizard.hp;
    fight.hit(foes[0], wizard, 10, 'basic');
    expect(before - wizard.hp).toBeCloseTo(8);
  });
  it('Hedge Knight’s Hauberk halves only the first hit', () => {
    const { fight, wizard, foes } = dressed({ armour: 'hedge-knights-hauberk' }, here, [beside]);
    wizard.armour = 0;
    fight.hit(foes[0], wizard, 10, 'basic'); fight.hit(foes[0], wizard, 10, 'basic');
    expect(wizard.maxHp - wizard.hp).toBe(15);
  });
  it('Mana Veil drains mana first, and never saves on empty mana', () => {
    const { fight, wizard, foes } = dressed({ effects: ['mana-veil'] }, here, [beside]);
    wizard.armour = 0;
    fight.hit(foes[0], wizard, 10, 'basic');
    expect([wizard.maxHp - wizard.hp, 100 - fight.mana]).toEqual([7, 3]);
    fight.mana = 0;
    fight.hit(foes[0], wizard, 10, 'basic');
    expect(wizard.maxHp - wizard.hp).toBe(17);
  });
  it('Executioner spares bosses', () => {
    const { fight, foes, wizard } = dressed({ effects: ['executioner'] }, here, [beside, far]);
    foes[0].boss = true;
    for (const f of foes) { f.hp = 5; fight.hit(wizard, f, 1, 'basic'); }
    expect(foes.map((f) => f.alive)).toEqual([true, false]);
  });
  it('Thornmail can’t reflect forever', () => {
    const { fight, foes, wizard } = dressed({ effects: ['thornmail'] }, here, [beside]);
    fight.hit(foes[0], wizard, 10, 'basic');
    expect(foes[0].hp).toBeLessThan(40);
  });
  it('kills by summons only count with Soul Tether', () => {
    for (const [ids, mana] of [[['soul-siphon'], 0], [['soul-siphon', 'soul-tether'], 8]] as const) {
      const { fight, foes } = dressed({ effects: [...ids] }, here, [far, beside]);
      fight.mana = 0;
      const s = fight.addSummon({ id: 'skeleton', name: 'Skeleton', hp: 50, powerShare: 9, attackSeconds: 9, stepSeconds: 9, range: 1, armour: 0, art: '' }, at(0, 0));
      fight.hit(s, foes[0], 999, 'basic');
      expect(fight.mana).toBe(mana);
    }
  });
});

describe('spells', () => {
  it('Unearth raises the last enemy killed at half HP', () => {
    const { fight, foes, cast } = dressed({ weapon: 'gravediggers-spade' }, here, [far, beside]);
    expect(conditionMet(fight, { type: 'can-unearth' })).toBe(false);
    fight.kill(foes[0], 'test');
    cast('unearth', null);
    const [raised] = fight.summonsAlive('raised');
    expect([raised.name, raised.hp]).toEqual(['Raised Thornling', 20]);
    expect(conditionMet(fight, { type: 'can-unearth' })).toBe(false);
  });
  it('bees vanish after 8 seconds', () => {
    const { fight, foes, cast } = dressed({ weapon: 'beekeepers-crook' }, here, [far]);
    foes[0].hp = foes[0].maxHp = 1e6; foes[0].damage = 0;
    fight.wizard.stunnedUntil = Infinity;
    cast('release-the-swarm', null);
    run(fight, 79);
    expect(fight.summonsAlive('bee')).toHaveLength(3);
    run(fight, 2);
    expect(fight.summonsAlive('bee')).toHaveLength(0);
  });
  it('Blood Lance never costs the wizard their last HP', () => {
    for (let seed = 1; seed < 30; seed++) {
      const { events, result } = runFight({ seed, kit: kitWith('sanguine-grimoire'), startHpShare: 0.32 });
      if (!result.won) expect(events.some((e) => e.type === 'death' && e.unit === 0)).toBe(true);
    }
  });
  it('Contagion, Supernova and Lunar Tide wait for their rules', () => {
    const { fight } = dressed({}, here, [far, beside]);
    expect(conditionMet(fight, { type: 'enemies-alive', min: 3 })).toBe(false);
    expect(conditionMet(fight, { type: 'enemies-poisoned', min: 2 })).toBe(false);
  });
});

describe('potions', () => {
  const withPotion = (potion: string, room?: 'elite') => {
    const kit = kitWith();
    kit.potions = [{ uid: 1, potion, charges: 3 }];
    const d = dressed({}, here, [beside], { kit, ...(room ? { room: { kind: room, layout: 'open-clearing' } } : {}) });
    d.wizard.armour = 0;
    return d;
  };
  it('Mana Phial fires when no spell is affordable', () => {
    const { fight } = withPotion('mana-phial');
    fight.mana = 0;
    run(fight, 2);
    expect(fight.belt[0].charges).toBe(2);
  });
  it('Stoneskin Tonic fires only in tough rooms', () => {
    expect(withPotion('stoneskin-tonic').fight.bonusArmour).toBe(0);
    expect(withPotion('stoneskin-tonic', 'elite').fight.bonusArmour).toBe(50);
  });
  it('Full Restore heals to full at half HP', () => {
    const { fight, wizard, foes } = withPotion('full-restore');
    fight.hit(foes[0], wizard, 60, 'basic');
    expect(wizard.hp).toBe(wizard.maxHp);
  });
  it('Last Gasp blocks everything for 2 seconds', () => {
    const { fight, wizard, foes } = withPotion('last-gasp-vial');
    fight.hit(foes[0], wizard, 95, 'basic');
    fight.hit(foes[0], wizard, 9999, 'basic');
    expect(wizard.hp).toBe(70);
    fight.now += 2100;
    fight.hit(foes[0], wizard, 9999, 'basic');
    expect(fight.outcome).toBe('loss');
  });
  it('fires only the highest trigger when one hit sets off several', () => {
    const kit = kitWith();
    kit.potions = [{ uid: 1, potion: 'minor-health', charges: 1 }, { uid: 2, potion: 'full-restore', charges: 1 }];
    const { fight, wizard, foes } = dressed({}, here, [beside], { kit });
    fight.hit(foes[0], wizard, 90, 'basic');
    expect(fight.belt.map((b) => b.charges)).toEqual([1, 0]);
  });
});

it.each(modifiers.map((m) => [m.id, m] as const))('the %s modifier works in a fight', (_, m) => {
  const { fight } = dressed({}, here, [beside, far], { modifiers: [m] });
  finish(fight);
  expect(fight.outcome).toBe('win');
});
