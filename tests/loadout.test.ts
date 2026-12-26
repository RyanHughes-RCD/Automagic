import { describe, expect, it } from 'vitest';
import { getItem, getSpell, styles } from '../src/sim/content';
import { buildLoadout, kitWith, scoreStyle } from '../src/sim/loadout';
import { spellOrder } from '../src/sim/wizard';
import type { ItemDef } from '../src/sim/types';

const fake = (slot: 'armour' | 'ring', style: ItemDef['style']): ItemDef =>
  ({ id: 'x', name: 'x', slot, from: 'common', style, tags: [], stats: {}, perks: [], perkText: '', icon: 'x' });

describe('fighting style', () => {
  it.each([
    ['apprentice-wand', 'cautious'], ['storm-rod', 'cautious'],
    ['runed-spellsword', 'aggressive'], ['necromancers-skull', 'commander'],
  ])('%s fights as %s', (weapon, style) => expect(buildLoadout(kitWith(weapon)).style).toBe(style));

  it('matches the doc’s example: Aggressive beats Guardian 5 to 2', () => {
    const r = scoreStyle(getItem('runed-spellsword'), fake('armour', 'guardian'), fake('ring', 'aggressive'));
    expect([r.style, r.points.aggressive, r.points.guardian]).toEqual(['aggressive', 5, 2]);
  });
  it('lets the weapon break ties', () => {
    const oneSpell = { ...getItem('storm-rod'), spells: ['chain-lightning'] };
    expect(scoreStyle(oneSpell, fake('armour', 'aggressive'), fake('ring', null)).style).toBe('cautious');
  });
  it('puts situational spells before ones that are always ready', () => {
    const order = spellOrder([getSpell('rune-strike'), getSpell('cleave')], styles.aggressive.behaviour!);
    expect(order.map((s) => s.id)).toEqual(['cleave', 'rune-strike']);
  });
});

it('scales item stats by rarity and rounds to whole numbers', () => {
  const sword = buildLoadout(kitWith('runed-spellsword')).stats;
  expect([sword.armour, sword.maxHp]).toEqual([5 + 12, 105]); // 10 x 1.15 = 11.5, rounded up
  expect(buildLoadout(kitWith('necromancers-skull')).stats.summonPower).toBe(117);
  expect(buildLoadout(kitWith('storm-rod')).stats.haste).toBe(5);
});
