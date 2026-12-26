import { baseRules, getItem, getPotion, lootRules, RARITIES, type Cost, type StationId } from '../sim/content';
import type { Rarity } from '../sim/types';
import { MATERIALS, type Craft } from '../game/state';
import type { Art } from '../render/manifest';
import { play } from './audio';
import { h, icon } from './dom';
import { capital, gearDetails, gearIcon, rarityName } from './gear';
import { amounts, type Context } from './menus';
import { closeSheets, confirm, openSheet } from './sheet';

const price = (art: Art, cost: Cost) => amounts(art, Object.entries(cost));
export function duration(ms: number): string {
  const minutes = Math.ceil(ms / 60_000);
  if (minutes <= 1) return 'under a minute';
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
}
const purse = ({ game, art }: Context) => amounts(art, [...MATERIALS, 'dust' as const, 'cores' as const].map((k) => [k, game.save.bank[k]] as [string, number]));

export function baseScreen(ctx: Context): Node[] {
  const { game, art, redraw } = ctx;
  const now = Date.now();
  return [
    h('header', { class: 'slim' }, h('h1', null, 'Base')), purse(ctx),
    h('div', { class: 'list' }, ...baseRules.stations.map(({ id, name, slot }) => {
      const craft = game.save.crafts[id];
      const ready = game.isReady(id, now);
      const status = !craft ? `Level ${game.save.stations[id]} · makes ${slot === 'potion' ? 'potions' : slot === 'armour' ? 'armour' : `${slot}s`}` : ready ? 'Ready to open' : `${capital(craft.target)} attempt · ${duration(craft.endsAt - now)} left`;
      return h('button', { class: `item station ${ready ? 'ready' : ''}`, onclick: () => (ready ? reveal(ctx, id) : ctx.go(`station:${id}`)) },
        icon(art, `building.${id}`), h('span', { class: 'words' }, h('b', null, name), h('small', null, status)), ready && h('span', { class: 'badge' }, 'Open'));
    })),
    h('h2', null, 'Buildings'),
    h('div', { class: 'list' }, ...baseRules.buildings.map(({ id, name, text, unit, values }) => {
      const level = game.save.buildings[id], cost = game.nextBuildingCost(id);
      return h('button', { class: 'item station', onclick: () => openSheet(name, [
        h('p', null, `${text}: ${values[level]}${unit}`), cost ? h('p', null, 'Next: ', h('b', { class: 'up' }, `${values[level + 1]}${unit}`)) : h('p', { class: 'quiet' }, 'Fully upgraded.'), cost && price(art, cost),
      ], cost ? [{ text: 'Upgrade', kind: 'primary', disabled: !game.canPay(cost), onclick: () => { game.upgradeBuilding(id); redraw(); } }] : []) },
      icon(art, `building.${id}`), h('span', { class: 'words' }, h('b', null, name), h('small', null, `${text}: ${values[level]}${unit}`)), !!cost && game.canPay(cost) && h('span', { class: 'badge' }, 'Upgrade'));
    })),
  ];
}

const target: Partial<Record<StationId, Rarity>> = {};

export function stationScreen(ctx: Context, id: StationId): Node[] {
  const { game, art, redraw } = ctx;
  const { name, slot } = baseRules.stations.find((s) => s.id === id)!;
  const open = game.targets(id);
  const chosen = target[id] && open.includes(target[id]) ? target[id] : open[0];
  const craft = game.save.crafts[id];
  const odds = game.craftOdds(id, chosen);
  const cost = game.craftCost(id, chosen);
  const blocked = game.craftBlocked(id, chosen);
  const upgrade = game.nextStationCost(id);
  const unlocks = baseRules.stationLevels[game.save.stations[id]]?.unlocks[0];
  const used = slot === 'potion' ? game.save.potions.filter((p) => game.refillCost(p) > 0) : [];
  const chance = (n: number) => `${n >= 10 ? n.toFixed(0) : n >= 1 ? n.toFixed(1) : n.toFixed(2)}%`;
  return [
    h('header', { class: 'with-back' }, h('button', { label: 'Back', onclick: () => ctx.go('base') }, '‹'), h('h1', null, name)), purse(ctx),
    h('div', { class: 'targets' }, ...RARITIES.map((r) => h('button', { pressed: r === chosen, disabled: !open.includes(r), onclick: () => { target[id] = r; redraw(); } }, rarityName(r)))),
    h('div', { class: 'odds' }, ...RARITIES.map((r, i) => {
      const fill = h('i', { class: `fill ${r}` });
      fill.style.width = `${odds[i]}%`;
      return h('div', null, rarityName(r), h('span', { class: 'track' }, fill), h('b', null, chance(odds[i])));
    })),
    h('p', { class: 'quiet' }, `Every target can make every rarity.${game.bump(id) ? ` This station’s ${Math.round(game.bump(id) * 100)}% luck is included.` : ''}`),
    h('div', { class: 'cost' }, price(art, cost), h('span', null, duration(lootRules.craft[chosen].minutes * 60_000))),
    craft && h('p', { class: 'last' }, `A ${craft.target} attempt is under way: ${duration(craft.endsAt - Date.now())} left.`),
    used.length > 0 && h('div', { class: 'list' }, h('h2', null, 'Refill potions'), ...used.map((p) => h('button', { class: 'item', disabled: game.save.bank.herbs < game.refillCost(p), onclick: () => { game.refill(p.uid); redraw(); } },
      icon(art, getPotion(p.potion).icon), h('span', { class: 'words' }, h('b', null, getPotion(p.potion).name), h('small', null, `${p.charges} of ${getPotion(p.potion).charges} charges`)), amounts(art, [['herbs', game.refillCost(p)]])))),
    upgrade && h('button', { class: 'upgrade', disabled: !game.canPay(upgrade), onclick: () => confirm(`Upgrade the ${name}?`, [h('p', null, `Opens ${unlocks} targets and raises luck to ${Math.round(baseRules.stationLevels[game.save.stations[id]].bump * 100)}%.`), price(art, upgrade)], 'Upgrade', () => { game.upgradeStation(id); redraw(); }, 'primary') },
      `Upgrade for ${unlocks} targets `, price(art, upgrade)),
    h('button', { class: 'primary', disabled: !!blocked, onclick: () => confirm(`Start a ${chosen} attempt?`, [h('p', null, 'Once started, a craft can’t be cancelled or refunded.'), price(art, cost)], 'Start', () => { game.startCraft(id, chosen, Date.now()); ctx.go('base'); }, 'primary') }, blocked ?? 'Start the craft'),
  ].filter((n): n is HTMLElement => !!n);
}

const STEP_MS = 420;

/** The glow climbs through the rarities and stops at the result. A tap skips ahead. */
function reveal(ctx: Context, id: StationId) {
  const { game, art } = ctx;
  const result = game.openCraft(id, Date.now()) as Craft['result'] | null;
  if (!result) return;
  const rarity = result.gear ? result.gear.rarity : getPotion(result.potion!.potion).rarity;
  const steps = RARITIES.slice(0, RARITIES.indexOf(rarity) + 1);
  const glow = h('div', { class: 'glow' }, icon(art, `building.${id}`));
  const label = h('p', { class: 'quiet' }, 'Tap to skip');
  const shade = h('div', { class: 'shade reveal' }, glow, label);
  let timer = 0;
  const done = () => {
    clearInterval(timer);
    play(RARITIES.indexOf(rarity) >= 3 ? 'prize' : 'win');
    shade.onclick = null;
    if (!result.gear) {
      const potion = getPotion(result.potion!.potion);
      glow.replaceChildren(h('span', { class: `frame ${rarity}` }, icon(art, potion.icon)));
      label.replaceWith(h('div', { class: 'result' }, h('h1', { class: rarity }, potion.name), h('p', null, potion.text), close()));
      return;
    }
    const gear = result.gear;
    glow.replaceChildren(gearIcon(art, gear));
    const details = gearDetails(art, gear) as HTMLElement[];
    // Unique effects come one at a time.
    details.filter((n) => n.classList.contains('unique')).forEach((n, i) => { n.style.animationDelay = `${0.4 + i * 0.7}s`; n.classList.add('arrive'); });
    label.replaceWith(h('div', { class: 'result' }, h('h1', { class: rarity }, getItem(gear.item).name), ...details, close()));
  };
  const close = () => h('button', { class: 'primary', onclick: () => { closeSheets(); ctx.redraw(); } }, 'Take it');
  let step = 0;
  const climb = () => { if (step >= steps.length) { done(); return; } glow.className = `glow g-${steps[step++]}`; play('climb'); };
  climb();
  timer = window.setInterval(climb, STEP_MS);
  shade.onclick = () => { glow.className = `glow g-${rarity}`; done(); };
  document.querySelector('#app')!.append(shade);
}
