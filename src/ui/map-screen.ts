import { getItem, getPotion, layouts, maps as allMaps, tuning, type Difficulty } from '../sim/content';
import { contractBonus } from '../sim/run';
import type { Setup } from '../game/state';
import { h } from './dom';
import type { Context } from './menus';
import { confirm } from './sheet';
import { openBestiary } from './yard-screen';

const setup: Setup = { map: 'forest', difficulty: 'easy', contract: 0 };
const DIFFICULTIES = Object.keys(tuning.difficulty) as Difficulty[];

/** Maps with a boss arena are ready to play. */
const maps = allMaps.filter((m) => layouts.some((l) => l.kind === 'boss' && l.maps.includes(m.id)));

export function mapScreen(ctx: Context): Node[] {
  const { game, redraw } = ctx;
  const map = maps.find((m) => m.id === setup.map)!;
  const pick = (change: Partial<Setup>) => () => { Object.assign(setup, change); redraw(); };
  const most = game.maxContract(setup.map);
  setup.contract = Math.min(setup.contract, most);
  const { roomsPerStretch, rewards } = tuning.difficulty[setup.difficulty];
  const contracts = Array.from({ length: Math.min(most, 6) + 1 }, (_, i) => i);
  return [
    h('header', { class: 'with-back' }, h('button', { label: 'Back', onclick: () => ctx.go('loadout') }, '‹'), h('h1', null, 'Choose a map')),
    h('div', { class: 'row' }, ...maps.map((m) => h('button', { class: 'map-card', pressed: m.id === setup.map, onclick: pick({ map: m.id }) },
      h('b', null, m.name), h('small', { class: 'quiet' }, `${m.materials.join(' and ')}`)))),
    h('div', { class: 'info' }, h('p', null, `${map.text}.`),
      h('p', null, h('b', { class: 'up' }, 'Favours '), map.favours.toLowerCase()), h('p', null, h('b', { class: 'down' }, 'Punishes '), map.punishes.toLowerCase())),
    h('button', { onclick: () => openBestiary(ctx, setup.map) }, 'Enemies met here'),
    h('div', { class: 'row' }, ...DIFFICULTIES.map((d) => h('button', { pressed: d === setup.difficulty, onclick: pick({ difficulty: d }) }, tuning.difficulty[d].name))),
    h('div', { class: 'versus' }, h('div', null, h('small', null, 'Map threat'), h('b', null, String(map.threat[setup.difficulty]))),
      h('div', null, h('small', null, 'Your kit rating'), h('b', null, String(game.kitRating)))),
    h('p', { class: 'quiet' }, `Neither number knows about synergy or matchups. ${roomsPerStretch} rooms to a gate, ${roomsPerStretch * 3} to the boss${rewards > 1 ? `, ${rewards}x materials and dust` : ''}.`),
    h('div', null, h('h2', null, 'Contract'), h('div', { class: 'contracts' }, ...contracts.map((c) => h('button', { pressed: c === setup.contract, onclick: pick({ contract: c }) },
      h('b', null, c ? `Boss ${c}` : 'Standard'), h('small', null, c ? `+${Math.round(contractBonus(c) * 100)}% loot` : 'Every gate'))))),
    h('p', { class: 'quiet' }, setup.contract ? `Every gate stays shut until boss ${setup.contract} falls.` : 'You can leave at any gate.'),
    h('button', { class: 'primary', onclick: () => confirmRun(ctx) }, 'Enter'),
  ];
}

function confirmRun(ctx: Context) {
  const { game } = ctx;
  const kit = game.kit();
  confirm(`Enter the ${maps.find((m) => m.id === setup.map)!.name}?`, [
    h('p', null, 'If you die, you lose:'),
    h('ul', { class: 'lines' }, ...[kit.weapon, kit.armour, kit.ring].map((g) => h('li', { class: g.rarity }, getItem(g.item).name, g.uid ? '' : ' (free)')),
      ...kit.potions.map((p) => h('li', null, getPotion(p.potion).name, p.uid ? '' : ' (free)')), h('li', null, 'Everything you find')),
    ...(ctx.riskLines?.() ?? []),
  ], 'Enter', () => { game.startRun(setup); ctx.redraw(); }, 'primary');
}
