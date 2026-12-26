import glossary from '../../data/glossary.json';
import { getEffect, getItem, getPotion, getSpell, sets, styles } from '../sim/content';
import { buildLoadout, itemStat, type Kit, type Loadout } from '../sim/loadout';
import type { Gear, PotionStack, Rarity, StatId } from '../sim/types';
import type { Art } from '../render/manifest';
import { h, icon } from './dom';
import { openSheet } from './sheet';

export const statInfo = glossary.stats as Record<StatId, { name: string; short: string; unit: string; text: string }>;
export const STATS = Object.keys(statInfo) as StatId[];
export const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
const SLOT_NAMES = { weapon: 'Weapon', armour: 'Armour', ring: 'Ring' };
const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);
export const statText = (stat: StatId, value: number) => `${signed(value)}${statInfo[stat].unit} ${statInfo[stat].name}`;

/** A word that explains itself when tapped. */
export function term(label: string, title: string, text: string, className = 'term') {
  return h('button', { class: className, onclick: () => { openSheet(title, [h('p', null, text)]); } }, label);
}
export function tagTerm(tag: string) {
  const set = sets[tag];
  return term(set.name, `${set.name} set`, `Two worn items: ${set.two.text}. Three: ${set.three.text}.`);
}
/** Buttons for each status effect a text mentions. */
function mentioned(text: string) {
  return Object.entries(glossary.effects)
    .filter(([name]) => new RegExp(`\\b${name}`, 'i').test(text) || (name === 'Burn' && /burn/i.test(text)) || (name === 'Poison' && /poison/i.test(text)))
    .map(([name, about]) => term(name, name, about));
}

export const rarityName = (rarity: Rarity) => h('span', { class: `rarity ${rarity}` }, capital(rarity));

export function gearIcon(art: Art, gear: Gear) { return h('span', { class: `frame ${gear.rarity}` }, icon(art, getItem(gear.item).icon)); }

/** Icon, name and rarity, as a button. */
export function gearRow(art: Art, gear: Gear, onclick: () => void, note?: string) {
  const item = getItem(gear.item);
  return h('button', { class: 'item', onclick }, gearIcon(art, gear),
    h('span', { class: 'words' }, h('b', { class: gear.rarity }, item.name), h('small', null, rarityName(gear.rarity), note ? ` · ${note}` : item.starter ? ' · Free' : '')), gear.locked && h('span', { class: 'quiet' }, 'Locked'));
}
export function potionRow(art: Art, stack: PotionStack, onclick: () => void, note?: string) {
  const potion = getPotion(stack.potion);
  return h('button', { class: 'item', onclick }, h('span', { class: `frame ${potion.rarity}` }, icon(art, potion.icon)),
    h('span', { class: 'words' }, h('b', { class: potion.rarity }, potion.name), h('small', null, `${stack.charges} of ${potion.charges} charge${potion.charges === 1 ? '' : 's'}`, note ? ` · ${note}` : '')));
}

/** Everything about one item. */
export function gearDetails(art: Art, gear: Gear): Node[] {
  const item = getItem(gear.item);
  const list = [
    h('p', { class: 'quiet' }, rarityName(gear.rarity), ` ${SLOT_NAMES[item.slot].toLowerCase()}`, item.range ? ` · range ${item.range}` : '', item.style ? ` · ${styles[item.style].name}` : ''),
    item.tags.length > 0 && h('div', { class: 'tags' }, ...item.tags.map(tagTerm)),
    h('ul', { class: 'lines' },
      ...Object.entries(item.stats).map(([stat, value]) => h('li', null, statText(stat as StatId, itemStat(value, gear)))),
      ...gear.bonuses.map((b) => h('li', { class: 'bonus' }, statText(b.stat, b.value))),
      item.perkText && h('li', null, item.perkText)),
    ...gear.effects.map((id) => h('p', { class: `unique ${gear.rarity}` }, h('b', null, `${getEffect(id).name}: `), getEffect(id).text)),
    ...(item.spells ?? []).map((id) => spellRow(art, id)),
  ].filter((n): n is Exclude<typeof n, false> => !!n);
  const words = mentioned([item.perkText, ...(item.spells ?? []).map((s) => getSpell(s).text)].join(' '));
  if (words.length) list.push(h('div', { class: 'tags' }, ...words));
  return list;
}

export function spellRow(art: Art, id: string) {
  const spell = getSpell(id);
  return h('div', { class: 'spell-row' }, icon(art, spell.icon),
    h('p', null, h('b', null, `${spell.name} `), h('span', { class: 'mana' }, `${spell.mana} mana${spell.hp ? `, ${spell.hp} HP` : ''}`), h('br', null), h('span', { class: 'quiet' }, spell.text)));
}

/** What changes between two kits: stats, style and set bonuses. */
export function comparison(from: Loadout, to: Loadout, title: string): Node {
  const lines: Node[] = [];
  for (const stat of STATS) {
    const change = to.stats[stat] - from.stats[stat];
    if (change) lines.push(h('li', { class: change > 0 ? 'up' : 'down' }, statText(stat, change)));
  }
  if (from.style !== to.style) lines.push(h('li', { class: 'swap' }, `Fights as ${styles[to.style].name} instead of ${styles[from.style].name}`));
  const bonuses = (l: Loadout) => l.sets.flatMap(({ set, count }) => [count >= 2 && `${set.name} (2): ${set.two.text}`, count >= 3 && `${set.name} (3): ${set.three.text}`]).filter((t): t is string => !!t);
  const before = bonuses(from), after = bonuses(to);
  for (const text of after) if (!before.includes(text)) lines.push(h('li', { class: 'up' }, `Gains ${text}`));
  for (const text of before) if (!after.includes(text)) lines.push(h('li', { class: 'down' }, `Loses ${text}`));
  return h('div', { class: 'compare' }, h('h3', null, title),
    lines.length ? h('ul', { class: 'lines' }, ...lines) : h('p', { class: 'quiet' }, 'No change to stats, style or sets'));
}
export const compareKits = (from: Kit, to: Kit, title = 'If you equip this') => comparison(buildLoadout(from), buildLoadout(to), title);
