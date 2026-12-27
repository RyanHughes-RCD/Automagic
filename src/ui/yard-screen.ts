import { enemies, getEnemy, getMap } from '../sim/content';
import type { EnemyDef } from '../sim/types';
import { DUMMY, yardFight, yardReport } from '../sim/yard';
import type { Art } from '../render/manifest';
import { h } from './dom';
import { FightPanel } from './fight-panel';
import type { Context } from './menus';
import { openSheet } from './sheet';

/** The first frame of a unit's walk, facing the player. */
function portrait(art: Art, def: EnemyDef) {
  const { url, entry } = art.get(`${def.art}.walk`);
  const node = h('span', { class: 'portrait' });
  // Frames up to 64 px have empty edges, so those are cropped instead of shrunk.
  const scale = entry.frameWidth <= 64 ? 1 : 48 / entry.frameWidth;
  const crop = (48 - entry.frameWidth * scale) / 2;
  node.style.backgroundImage = `url("${url}")`;
  node.style.backgroundSize = `${entry.frameWidth * entry.frames * scale}px auto`;
  node.style.backgroundPosition = `${crop}px ${crop}px`;
  return node;
}

const traits = (def: EnemyDef) => [`${def.hp} HP`, `${def.damage} damage every ${def.attackSeconds} s`, `range ${def.range}`, def.armour && `${def.armour} Armour`].filter((t) => !!t).join(', ');

export function openBestiary({ game, art }: Context, map: string) {
  const local = enemies.filter((e) => e.map === map || e.map === 'any');
  openSheet(`Enemies of the ${getMap(map).name}`, [h('div', { class: 'list' }, ...local.map((e) => (game.save.met.includes(e.id)
    ? h('div', { class: 'beast' }, portrait(art, e), h('p', null, h('b', null, e.name), h('br', null), h('span', { class: 'quiet' }, traits(e)), h('br', null), e.text))
    : h('p', { class: 'quiet' }, e.behaviour.boss ? 'A boss you haven’t met' : 'Something you haven’t met')))),
  h('p', { class: 'quiet' }, 'Numbers are for Easy, iteration 1.')]);
}

let target = DUMMY;

/** Practice fights. They cost nothing and change nothing. */
export function yardScreen(ctx: Context): Node[] {
  const { game, art, redraw } = ctx;
  const kit = game.kit();
  const known = [DUMMY, ...game.dummies()];
  if (!known.includes(target)) target = DUMMY;
  const report = yardReport(kit, target);
  const number = (value: number | null, digits: number, unit: string, none: string) => (value === null ? none : `${value.toFixed(digits)}${unit}`);
  const def = getEnemy(target);
  return [
    h('header', { class: 'with-back' }, h('button', { label: 'Back', onclick: () => ctx.go('loadout') }, '‹'), h('h1', null, 'Training yard')),
    h('p', { class: 'quiet' }, 'Dummies copy enemies you have met. Practice costs nothing.'),
    h('div', { class: 'pair' }, ...known.map((id) => h('button', { class: 'item', pressed: id === target, onclick: () => { target = id; redraw(); } }, portrait(art, getEnemy(id)), getEnemy(id).name))),
    h('p', null, def.text),
    h('div', { class: 'numbers' },
      h('div', null, h('b', null, number(report.damagePerSecond, 1, '', '0')), h('small', null, 'damage a second')),
      h('div', null, h('b', null, number(report.healingPerKill, 1, ' HP', '–')), h('small', null, 'healed per kill')),
      h('div', null, h('b', null, number(report.secondsOfMana, 0, ' s', 'Never')), h('small', null, 'until mana runs out'))),
    h('p', { class: 'quiet' }, 'Averages of 12 practice fights, up to 30 seconds each.'),
    h('button', { class: 'primary', onclick: () => watch(ctx) }, 'Watch one'),
  ];
}

function watch(ctx: Context) {
  const root = document.querySelector<HTMLElement>('#app')!;
  const panel = new FightPanel(ctx.art, ctx.game.save.settings);
  let seed = Math.floor(Math.random() * 1e6);
  const play = () => panel.start(yardFight(ctx.game.kit(), target, seed++), {
    caption: getEnemy(target).name, buttons: [{ text: 'Back to the yard', onclick: () => { panel.stop(); ctx.redraw(); } }, { text: 'Again', onclick: play }],
  });
  root.replaceChildren(panel.root);
  play();
}
