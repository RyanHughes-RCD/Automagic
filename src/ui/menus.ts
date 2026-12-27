import { getItem, getPotion, kits, RARITIES, sets, styles } from '../sim/content';
import { freshPotion, plainGear } from '../sim/loadout';
import type { Gear, Slot, StyleId } from '../sim/types';
import { SHELF_SLOTS, SLOTS, type Game } from '../game/state';
import type { Art } from '../render/manifest';
import { wizardPicture } from '../render/wizard';
import { h, icon } from './dom';
import { capital, compareKits, gearDetails, gearRow, potionRow, STATS, statInfo, term } from './gear';
import { closeSheets, confirm, openSheet } from './sheet';

export interface Context { game: Game; art: Art; redraw: () => void; go: (screen: string) => void; riskLines?: () => Node[] }

const isGrand = (gear: Gear) => RARITIES.indexOf(gear.rarity) >= RARITIES.indexOf('legendary');

/** Details, comparison and actions for an item the player owns. */
export function openGear({ game, art, redraw }: Context, gear: Gear) {
  const item = getItem(gear.item);
  const worn = game.worn(item.slot);
  const wearing = worn === gear || (item.starter && worn.uid === 0);
  const refresh = () => { closeSheets(); redraw(); };
  const { material, amount, dust } = game.scrapValue(item.slot, gear.rarity);
  const scrap = () => { game.scrap(gear.uid); refresh(); };
  openSheet(h('span', { class: gear.rarity }, item.name), [
    ...gearDetails(art, gear), !wearing && compareKits(game.kit(), game.kit(gear)),
    gear.uid > 0 && h('p', { class: 'quiet' }, `Scrap value: ${amount} ${material}, ${dust} dust`),
  ], [
    ...(gear.uid ? [
      { text: 'Scrap', disabled: gear.locked, stay: isGrand(gear), onclick: () => {
        if (isGrand(gear)) confirm(`Scrap ${item.name}?`, [h('p', null, `This ${capital(gear.rarity)} item will be gone for good.`)], 'Scrap it', scrap);
        else scrap();
      } },
      { text: gear.locked ? 'Unlock' : 'Lock', onclick: () => { game.toggleLock(gear.uid); refresh(); } },
    ] : []),
    wearing
      ? { text: gear.uid ? 'Take off' : 'Equipped', disabled: !gear.uid, onclick: () => { game.equip(item.slot, null); refresh(); } }
      : { text: 'Equip', kind: 'primary' as const, onclick: () => { game.equip(item.slot, gear.uid || null); refresh(); } },
  ]);
}

export function loadoutScreen(ctx: Context): Node[] {
  const { game, art } = ctx;
  const { loadout } = game;
  const pick = (slot: Slot) => {
    const starter = plainGear(slot === 'weapon' ? kits.weapons[0] : kits[slot]);
    const owned = game.save.gear.filter((g) => getItem(g.item).slot === slot);
    openSheet(`Choose ${slot === 'armour' ? 'armour' : `a ${slot}`}`, [h('div', { class: 'list' },
      ...[...owned, starter].map((g) => gearRow(art, g, () => openGear(ctx, g), game.isWorn(g.uid) || (!g.uid && game.save.worn[slot] === null) ? 'Equipped' : undefined)))]);
  };
  const pickPotion = (index: 0 | 1) => {
    const choose = (uid: number | null) => { game.setBelt(index, uid); closeSheets(); ctx.redraw(); };
    const free = freshPotion(kits.potions[0]);
    openSheet(index ? 'Second belt slot' : 'First belt slot', [h('div', { class: 'list' },
      ...game.save.potions.map((p) => h('div', null, potionRow(art, p, () => choose(p.uid), game.save.belt.includes(p.uid) ? 'On the belt' : undefined), h('p', { class: 'quiet hint' }, getPotion(p.potion).text))),
      index === 0
        ? h('div', null, potionRow(art, free, () => choose(null), 'Free'), h('p', { class: 'quiet hint' }, getPotion(free.potion).text))
        : h('button', { class: 'item', onclick: () => choose(null) }, 'Leave it empty'))]);
  };
  const belt = (index: 0 | 1) => {
    const stack = game.potion(game.save.belt[index]) ?? (index ? null : freshPotion(kits.potions[0]));
    return stack ? potionRow(art, stack, () => pickPotion(index)) : h('button', { class: 'item empty', onclick: () => pickPotion(index) }, 'Empty belt slot');
  };
  const points = (Object.entries(loadout.stylePoints) as [StyleId, number][]).filter(([, n]) => n > 0).map(([id, n]) => `${styles[id].name} ${n}`).join(', ');
  return [
    h('header', { class: 'slim' }, h('h1', null, 'Loadout')),
    h('div', { class: 'worn' }, h('div', { class: 'list' }, ...SLOTS.map((slot) => gearRow(art, game.worn(slot), () => pick(slot)))),
      wizardPicture(art, { armour: game.worn('armour').item, weapon: game.worn('weapon').item })),
    h('div', { class: 'pair' }, belt(0), belt(1)),
    h('p', { class: 'style' }, h('b', null, styles[loadout.style].name), ` ${styles[loadout.style].description} `, h('span', { class: 'quiet' }, `(${points})`)),
    h('div', { class: 'stats' }, ...STATS.map((stat) => {
      const { name, short, unit, text } = statInfo[stat];
      const button = term('', name, text, 'stat');
      button.append(h('small', null, short), h('b', null, `${loadout.stats[stat]}${unit}`));
      return button;
    })),
    h('div', { class: 'sets' }, ...loadout.sets.map(({ tag, count, set }) => h('p', { class: count >= 2 ? '' : 'quiet' },
      h('b', null, `${set.name} ${count}/3`), ` ${count >= 2 ? set.two.text : `One more: ${set.two.text}`}`,
      count === 2 && h('span', { class: 'quiet' }, `. One more: ${set.three.text}`), count >= 3 && `. ${sets[tag].three.text}`))),
    h('div', { class: 'row foot' }, h('button', { onclick: () => ctx.go('yard') }, 'Test this kit'), h('button', { class: 'primary', onclick: () => ctx.go('map') }, 'Choose a map')),
  ];
}

let slotFilter: Slot | 'potion' | null = null;
let tagFilter: string | null = null;

export function stashScreen(ctx: Context): Node[] {
  const { game, art, redraw } = ctx;
  const { save } = game;
  const slotButton = (id: typeof slotFilter, text: string) => h('button', { pressed: slotFilter === id, onclick: () => { slotFilter = id; if (id === 'potion') tagFilter = null; redraw(); } }, text);
  const shown = save.gear
    .filter((g) => (!slotFilter || getItem(g.item).slot === slotFilter) && (!tagFilter || getItem(g.item).tags.includes(tagFilter)))
    .sort((a, b) => RARITIES.indexOf(b.rarity) - RARITIES.indexOf(a.rarity) || getItem(a.item).name.localeCompare(getItem(b.item).name));
  const tags = Object.keys(sets).filter((tag) => save.gear.some((g) => getItem(g.item).tags.includes(tag)));
  const potion = (uid: number) => {
    const stack = game.potion(uid)!, def = getPotion(stack.potion);
    openSheet(def.name, [h('p', null, def.text), h('p', { class: 'quiet' }, `${stack.charges} of ${def.charges} charges left. Choose potions for the belt on the Loadout tab.`)],
      [{ text: 'Pour away', kind: 'danger', stay: true, onclick: () => confirm(`Pour away ${def.name}?`, [h('p', null, 'You get nothing back.')], 'Pour it away', () => { game.pourAway(uid); closeSheets(); redraw(); }) }]);
  };
  return [
    h('header', null, h('h1', null, 'Stash'), h('p', { class: 'quiet' }, `${save.gear.length} of ${game.vaultSlots} vault slots · ${save.potions.length} of ${SHELF_SLOTS} potions`)),
    h('div', { class: 'row filters' }, slotButton(null, 'All'), slotButton('weapon', 'Weapons'), slotButton('armour', 'Armour'), slotButton('ring', 'Rings'), slotButton('potion', 'Potions')),
    slotFilter !== 'potion' && tags.length > 0 && h('div', { class: 'tags' }, ...tags.map((tag) => h('button', { class: 'term', pressed: tagFilter === tag, onclick: () => { tagFilter = tagFilter === tag ? null : tag; redraw(); } }, sets[tag].name))),
    h('div', { class: 'list' },
      ...(slotFilter === 'potion' ? [] : shown.map((g) => gearRow(art, g, () => openGear(ctx, g), game.isWorn(g.uid) ? 'Equipped' : undefined))),
      ...((slotFilter && slotFilter !== 'potion') || tagFilter ? [] : save.potions.map((p) => potionRow(art, p, () => potion(p.uid), save.belt.includes(p.uid) ? 'On the belt' : undefined)))),
    !save.gear.length && !save.potions.length && h('p', { class: 'quiet' }, 'Nothing here yet. Extract from a run to bring gear home. The starter kit is always free.'),
  ].filter((n): n is HTMLElement => !!n);
}

/** After an extraction: keep or scrap each drop. */
export function unpackScreen(ctx: Context): Node[] {
  const { game, art, redraw } = ctx;
  const { gear, potions } = game.save.unpack!;
  const left = gear.length + potions.length;
  const act = (run: () => void) => () => { run(); closeSheets(); redraw(); };
  return [
    h('header', null, h('h1', null, 'Unpack'), h('p', { class: 'quiet' }, `${game.freeSlots} free vault slot${game.freeSlots === 1 ? '' : 's'} · ${SHELF_SLOTS - game.save.potions.length} free potion places`)),
    h('div', { class: 'list' },
      ...gear.map((g, i) => {
        const { slot, name } = getItem(g.item);
        const { material, amount, dust } = game.scrapValue(slot, g.rarity);
        const scrap = act(() => game.scrapDrop(i));
        return h('div', { class: 'drop' },
          gearRow(art, g, () => openSheet(h('span', { class: g.rarity }, name), [...gearDetails(art, g), compareKits(game.kit(), game.kit(g))])),
          h('div', { class: 'row' },
            h('button', { onclick: () => (isGrand(g) ? confirm(`Scrap ${name}?`, [h('p', null, `This ${capital(g.rarity)} item will be gone for good.`)], 'Scrap it', scrap) : scrap()) }, h('span', null, 'Scrap', h('small', { class: 'quiet' }, `${amount} ${material}, ${dust} dust`))),
            h('button', { disabled: game.freeSlots <= 0, onclick: act(() => game.keepGear(i)) }, 'Keep')));
      }),
      ...potions.map((p, i) => h('div', { class: 'drop' }, potionRow(art, p, () => openSheet(getPotion(p.potion).name, [h('p', null, getPotion(p.potion).text)])),
        h('div', { class: 'row' }, h('button', { onclick: act(() => game.leavePotion(i)) }, 'Leave it'),
          h('button', { disabled: game.save.potions.length >= SHELF_SLOTS, onclick: act(() => game.keepPotion(i)) }, 'Keep'))))),
    game.freeSlots <= 0 && gear.length > 0 && h('div', null, h('p', { class: 'quiet' }, 'The vault is full. Scrap something to make room:'),
      h('div', { class: 'list' }, ...game.save.gear.map((g) => gearRow(art, g, () => openGear(ctx, g), game.isWorn(g.uid) ? 'Equipped' : undefined)))),
    h('button', { class: 'primary', disabled: left > 0, onclick: act(() => game.closeUnpack()) }, left ? `${left} to sort` : 'Done'),
  ].filter((n): n is HTMLElement => !!n);
}

export const amounts = (art: Art, list: [string, number][]) =>
  h('span', { class: 'amounts' }, ...list.map(([id, n]) => h('span', { label: `${n} ${id}` }, icon(art, `material.${id}`), String(n))));
