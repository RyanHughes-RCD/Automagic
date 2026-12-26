import { branches, getNode, skillNodes, tuning } from '../sim/content';
import type { SkillNode } from '../sim/types';
import { h, icon } from './dom';
import { compareKits, spellRow } from './gear';
import type { Context } from './menus';
import { closeSheets, confirm, openSheet } from './sheet';

let branch = branches[0].id;
const KINDS = { small: 'Small', large: 'Large', spell: 'Learned spell', keystone: 'Keystone' };

/** The XP bar, with the part a death would take marked. */
export function xpBar(bar: number, size: number, atRisk = 0) {
  const fill = h('i', null), risk = h('i', { class: 'risked' });
  fill.style.width = `${(100 * bar) / size}%`;
  risk.style.width = `${(100 * atRisk) / size}%`;
  risk.style.left = `${(100 * (bar - atRisk)) / size}%`;
  return h('div', { class: 'bar xp' }, fill, atRisk > 0 && risk, h('span', null, `XP ${Math.floor((100 * bar) / size)}%`));
}

function openNode(ctx: Context, node: SkillNode) {
  const { game, art, redraw } = ctx;
  const state = game.canLearn(node.id);
  const act = (run: () => void) => () => { run(); closeSheets(); redraw(); };
  const kit = game.kit();
  const using = !!node.spell && game.build.learned === node.spell;
  const after = { ...kit, skills: [...game.build.nodes, node.id], learned: node.spell && !kit.learned ? node.spell : kit.learned };
  const why = { yes: '', owned: '', 'no-points': 'You have no points to spend.', locked: `Learn anything in the row above first.` }[state];
  openSheet(node.name, [
    h('p', { class: 'quiet' }, KINDS[node.kind]),
    node.spell ? spellRow(art, node.spell) : h('p', null, node.text),
    node.spell && h('p', { class: 'quiet' }, 'A wizard uses one learned spell at a time, and keeps it through death.'),
    state !== 'owned' && !node.spell && node.perks.some((p) => p.type.startsWith('stat') || p.type.startsWith('max-')) && compareKits(kit, after, 'If you learn this'), why && h('p', { class: 'quiet' }, why),
  ], state !== 'owned'
    ? [{ text: 'Learn', kind: 'primary', disabled: state !== 'yes', onclick: act(() => game.learn(node.id)) }]
    : node.spell ? [{ text: using ? 'Stop using it' : 'Use this spell', kind: 'primary', onclick: act(() => game.useSpell(using ? null : node.spell!)) }] : []);
}

export function skillsScreen(ctx: Context): Node[] {
  const { game, art, redraw } = ctx;
  const { build, save } = game;
  const here = branches.find((b) => b.id === branch)!;
  const tiers = [...new Set(skillNodes.filter((n) => n.branch === branch).map((n) => n.tier))];
  const price = game.respecPrice;
  const spent = (id: string) => build.nodes.filter((n) => getNode(n).branch === id).length;
  const rename = () => {
    const input = document.createElement('input');
    Object.assign(input, { type: 'text', value: build.name, maxLength: 20 });
    openSheet('Name this build', [h('div', { class: 'seed' }, input)], [{ text: 'Save', kind: 'primary', onclick: () => { game.nameBuild(input.value); redraw(); } }]);
  };
  return [
    h('header', { class: 'slim' }, h('h1', null, `${game.pointsLeft} point${game.pointsLeft === 1 ? '' : 's'} to spend`)),
    xpBar(save.xp.bar, game.barSize()),
    h('p', { class: 'quiet' }, save.xp.points < tuning.skills.maxPoints ? `A full bar earns a point. ${save.xp.points} of ${tuning.skills.maxPoints} earned.` : `All ${tuning.skills.maxPoints} points earned. Each full bar now pays ${tuning.skills.dustPerExtraBar} dust.`),
    game.buildSlots > 1 && h('div', { class: 'row' }, ...Array.from({ length: game.buildSlots }, (_, i) => h('button', { pressed: i === save.build, onclick: () => { game.pickBuild(i); redraw(); } }, save.builds[i]?.name ?? `Build ${i + 1}`))),
    h('div', { class: 'branches' }, ...branches.map((b) => h('button', { pressed: b.id === branch, onclick: () => { branch = b.id; redraw(); } }, h('b', null, b.name), h('small', null, spent(b.id) ? `${spent(b.id)} learned` : '–')))),
    h('p', { class: 'quiet' }, `${here.text}.`),
    h('div', { class: 'tree' }, ...tiers.map((tier) => h('div', null, ...skillNodes.filter((n) => n.branch === branch && n.tier === tier).map((node) => {
      const state = game.canLearn(node.id);
      return h('button', { class: `node ${node.kind} ${state}`, onclick: () => openNode(ctx, node) },
        icon(art, node.spell ? `spell.${node.spell}` : `node.${node.kind}`),
        h('span', { class: 'words' }, h('b', null, node.name), h('small', null, node.spell ? (build.learned === node.spell ? 'In use' : 'Spell') : node.text)));
    })))),
    h('div', { class: 'row' }, h('button', { onclick: rename }, 'Name build'),
      h('button', { disabled: !build.nodes.length || save.bank.dust < price, onclick: () => confirm('Respec this build?', [
        h('p', null, `All ${build.nodes.length} points come back for ${price} dust. The next respec will cost ${price + tuning.skills.respecStep}, and the price never resets.`)], `Pay ${price} dust`, () => { game.respec(); redraw(); }) }, `Respec: ${price} dust`)),
  ].filter((n): n is HTMLElement => !!n);
}
