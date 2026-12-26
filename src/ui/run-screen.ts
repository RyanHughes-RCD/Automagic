import { getItem, getMap, getPotion } from '../sim/content';
import { hazards, type Door, type DoorKind, type Run } from '../sim/run';
import type { Art } from '../render/manifest';
import { h, icon } from './dom';
import { FightPanel } from './fight-panel';
import { hpGraph, sources } from './recap';
import { careful } from '../sim/autopath';
import { gearDetails, gearRow, potionRow } from './gear';
import { openSheet } from './sheet';
import { xpBar } from './skills-screen';
import type { Game } from '../game/state';

const DOORS: Record<DoorKind | 'unknown', { name: string; text: string }> = {
  combat: { name: 'Fight', text: 'An ordinary fight' },
  elite: { name: 'Elite', text: 'One dangerous enemy, better rewards' },
  treasure: { name: 'Treasure', text: 'Free loot, unless it bites' },
  heal: { name: 'Fountain', text: 'Restores 30% of Max HP' },
  spring: { name: 'Mana spring', text: 'Refills mana' },
  shrine: { name: 'Shrine', text: 'A boon with a cost' },
  boss: { name: 'Boss', text: 'The end of this map' },
  unknown: { name: 'Unknown', text: 'Could be anything' },
};
const HAZARDS: Record<string, string> = { '#': 'hazard.pillar', '^': 'hazard.spikes', O: 'hazard.pit', '~': 'hazard.bramble', '*': 'hazard.crystal' };

/** Doors, gates and the recap around each fight. `onChange` fires after every room and decision. */
export class RunScreen {
  readonly root = h('section', { class: 'run' });
  private readonly between = h('div', { class: 'between' });
  private readonly panel: FightPanel;
  private readonly run: Run;

  constructor(private readonly art: Art, private readonly game: { run: Run | null; settleXp?: Game['settleXp']; barSize?: Game['barSize']; save?: Game['save'] }, private readonly done: () => void, private readonly onChange: () => void = () => {}) {
    this.run = game.run!;
    this.panel = new FightPanel(art, game.save?.settings, onChange);
    this.root.append(this.panel.root, this.between);
    this.show();
  }

  /** Call once the root is on the page, so the arena can line up with the screen. */
  show() {
    const { run } = this;
    const fighting = run.phase === 'fight';
    this.panel.root.hidden = !fighting;
    this.between.hidden = fighting;
    if (fighting) {
      this.panel.start(run.fight!, {
        caption: this.where(), floor: getMap(run.config.map).floor, buttons: [],
        onOver: () => {
          const { won, text } = this.result();
          this.panel.overlay.replaceChildren(h('div', { class: `banner ${won ? 'won' : 'lost'}` }, h('b', null, won ? 'Room cleared' : 'You died'), h('span', null, text),
            h('button', { class: 'primary', onclick: () => { run.finishFight(); this.onChange(); this.show(); } }, 'Continue')));
          this.panel.overlay.hidden = false;
        },
      });
      return;
    }
    this.panel.stop();
    this.between.replaceChildren(...(run.phase === 'doors' ? this.doors() : run.phase === 'gate' ? this.gate() : this.recap()));
    this.between.scrollTop = 0;
    this.autoPick();
  }

  /** With auto-path on, doors open by themselves after a moment. Gates always wait. */
  private autoPick() {
    const mode = this.game.save?.settings.autoPath;
    if (!mode || mode === 'off' || this.run.phase !== 'doors') return;
    const room = this.run.cleared;
    setTimeout(() => {
      if (!this.root.isConnected || this.run.phase !== 'doors' || this.run.cleared !== room || document.querySelector('.shade')) return;
      this.choose({ door: careful(this.run, mode) });
    }, 1200);
  }

  private result() {
    const fight = this.run.fight!;
    const lost = Math.round(this.run.carry.hp - fight.wizard.hp);
    return { won: fight.outcome === 'win', text: `${(fight.now / 1000).toFixed(1)} s · ${lost >= 0 ? `lost ${lost}` : `gained ${-lost}`} HP` };
  }

  private choose(choice: Parameters<Run['choose']>[0]) {
    this.run.choose(choice);
    this.onChange();
    this.show();
  }

  // --- Shared pieces ---------------------------------------------------------

  private vitals() {
    const { carry, loadout } = this.run;
    const bar = (kind: string, name: string, value: number, max: number) => {
      const fill = h('i', null);
      fill.style.width = `${(100 * value) / max}%`;
      return h('div', { class: `bar ${kind}` }, fill, h('span', null, `${name} ${Math.max(1, Math.round(value))} / ${max}`));
    };
    const potions = loadout.potions.map((p, i) => h('span', { class: carry.charges[i] ? 'charge' : 'charge empty' }, icon(this.art, p.icon), `x${carry.charges[i]}`));
    return h('div', { class: 'vitals' },
      h('div', { class: 'bars' }, bar('hp', 'HP', carry.hp, loadout.stats.maxHp), bar('mana', 'Mana', carry.mana, loadout.stats.maxMana)), ...potions);
  }

  private lootText() {
    const { materials, dust, cores, gear, potions } = this.run.loot;
    const parts = [...Object.entries(materials).filter(([, n]) => n).map(([name, n]) => `${n} ${name}`), `${dust} dust`];
    if (cores) parts.push(`${cores} boss core${cores > 1 ? 's' : ''}`);
    const found = gear.length + potions.length;
    if (found) parts.push(`${found} item${found > 1 ? 's' : ''}`);
    return parts.join(', ');
  }

  /** Room number within the iteration, and the iteration once there is more than one. */
  private where() {
    const { run } = this;
    const iteration = Math.floor(run.cleared / run.totalRooms) + 1;
    return `Room ${(run.cleared % run.totalRooms) + 1} of ${run.totalRooms}${iteration > 1 ? ` · Iteration ${iteration}` : ''}`;
  }

  /** Found gear can be read during a run, but not worn. */
  private bag() {
    const { gear, potions } = this.run.loot;
    if (!gear.length && !potions.length) return null;
    return h('button', { onclick: () => openSheet('Run bag', [h('p', { class: 'quiet' }, 'You can use these once you extract.'), h('div', { class: 'list' },
      ...gear.map((g) => gearRow(this.art, g, () => openSheet(h('span', { class: g.rarity }, getItem(g.item).name), gearDetails(this.art, g)))),
      ...potions.map((p) => potionRow(this.art, p, () => openSheet(getPotion(p.potion).name, [h('p', null, getPotion(p.potion).text)]))))]) }, `Look in the bag (${gear.length + potions.length})`);
  }

  /** The XP bar as it stands, with the slice a death would take. */
  private xp() {
    const { game, run } = this;
    if (!game.settleXp || !game.barSize) return null;
    const kept = game.settleXp(run.loot.xp, false, run.difficulty), dead = game.settleXp(run.loot.xp, true, run.difficulty);
    const size = game.barSize(kept.points);
    return h('div', null, xpBar(kept.bar, size, dead.lost), h('p', { class: 'quiet' }, `Dying costs ${Math.round((100 * dead.lost) / size)}% of the bar`));
  }

  private lastRoom() {
    const last = this.run.log[this.run.log.length - 1];
    if (!last) return null;
    const name = last.kind === 'mimic' ? 'The chest was a mimic' : DOORS[last.kind].name;
    return h('p', { class: 'last' }, `${name}: ${last.note}`);
  }

  private doorIcon(door: Door) { return icon(this.art, `door.${door.hidden ? 'unknown' : door.kind}`); }
  private hazardIcons(door: Door) {
    return door.hidden ? [] : hazards(door).map((t) => icon(this.art, HAZARDS[t]));
  }

  // --- Screens ---------------------------------------------------------------

  private doors() {
    const { run } = this;
    const step = run.cleared % run.roomsPerStretch;
    const left = run.roomsPerStretch - step;
    return [
      h('header', null, h('h1', null, run.nextIsBoss ? 'The boss is next' : 'Choose a door'),
        h('p', { class: 'quiet' }, `${this.where()} · ${left === 1 ? 'last room before' : `${left} rooms to`} the ${(run.cleared + left) % run.totalRooms ? 'gate' : 'end'}`)),
      this.vitals(), this.lastRoom(),
      h('div', { class: 'doors' }, ...run.doors.map((door, i) => {
        const info = DOORS[door.hidden ? 'unknown' : door.kind];
        return h('button', { class: 'card', onclick: () => this.choose({ door: i }) }, this.doorIcon(door),
          h('span', { class: 'words' }, h('b', null, info.name), h('small', { class: 'quiet' }, info.text)),
          h('span', { class: 'hazards' }, ...this.hazardIcons(door)));
      })),
      step + 1 < run.roomsPerStretch && h('div', { class: 'ahead' }, h('h2', null, 'After this room'), this.map(run.stretch.slice(step + 1))),
      h('p', { class: 'quiet' }, `At risk: ${this.lootText()}`), this.bag(),
    ].filter((n): n is HTMLElement => !!n);
  }

  /** One row per room, one icon per door. */
  private map(rooms: Door[][]) {
    return h('div', { class: 'map' }, ...rooms.map((doors) => h('div', null, ...doors.map((d) => this.doorIcon(d)))));
  }

  private gate() {
    const { run } = this;
    const { potions, weapon, armour, ring } = run.loadout;
    return [
      h('header', null, h('h1', null, run.atBoss ? 'The boss has fallen' : `Gate ${(run.cleared % run.totalRooms) / run.roomsPerStretch} is open`),
        h('p', { class: 'quiet' }, run.atBoss ? `Push into iteration ${run.bossesBeaten + 1}, and everything hits harder.` : `Push, and there’s no way out for ${run.roomsPerStretch} rooms.`)),
      this.vitals(), this.lastRoom(),
      h('div', { class: 'risk' }, h('h2', null, 'Lost if you die'),
        h('p', null, [weapon, armour, ring].map((i) => i.name).join(', ')),
        h('p', null, potions.map((p, i) => `${p.name} (${run.carry.charges[i]} left)`).join(', ')),
        h('p', null, this.lootText()), this.xp(), this.bag()),
      run.nextModifier && h('p', { class: 'last bad' }, h('b', null, `${run.nextModifier.name}: `), `${run.nextModifier.text}.`),
      h('div', { class: 'ahead' }, h('h2', null, 'Next stretch'), this.map(run.stretch)),
      h('div', { class: 'decide' },
        h('button', { class: 'extract', onclick: () => this.choose('extract') }, h('b', null, 'Extract'), h('small', null, 'Go home and keep everything')),
        h('button', { class: 'primary', onclick: () => this.choose('push') }, h('b', null, 'Push on'), h('small', null, 'More loot, no way back'))),
    ].filter((n): n is HTMLElement => !!n);
  }

  private xpResult(won: boolean) {
    const { game, run } = this;
    if (!game.settleXp || !game.barSize) return null;
    const before = game.settleXp(0, false, run.difficulty).points;
    const after = game.settleXp(run.loot.xp, !won, run.difficulty);
    const size = game.barSize(after.points), points = after.points - before;
    return h('div', null, xpBar(after.bar, size), h('p', { class: points ? 'up' : 'quiet' },
      points ? `${points} skill point${points > 1 ? 's' : ''} earned` : won ? 'XP kept' : `The death cost ${Math.round((100 * after.lost) / size)}% of the bar`));
  }

  private recap() {
    const { run } = this;
    const won = run.phase === 'extracted';
        return [
      h('header', null, h('h1', null, won ? 'You made it out' : `Killed by ${run.killedBy}`),
        h('p', { class: 'quiet' }, `${run.cleared} room${run.cleared === 1 ? '' : 's'} cleared`, !won && run.lastBlow && `. The last blow did ${Math.round(run.lastBlow.damage)}, and you had ${Math.max(1, Math.round(run.lastBlow.hp))} HP`)),
      h('p', { class: won ? 'last' : 'last bad' }, won ? `Kept ${this.lootText()}${run.contractBonus ? `, plus ${Math.round(run.contractBonus * 100)}% for the contract` : ''}` : `Lost the kit and ${this.lootText()}`),
      this.xpResult(won),
      h('h2', null, 'HP by room'), hpGraph(run) as HTMLElement,
      sources('Damage dealt', run.tally.damage, 'dealt', 4), sources('Damage taken', run.tally.taken, 'hp', 2), sources('Healing', run.tally.healing, 'healed', 2),
      h('p', { class: 'quiet' }, `${Math.round(run.tally.mana)} mana spent on spells`),
      h('button', { class: 'primary', onclick: this.done }, 'Done'),
    ].filter((n): n is Exclude<typeof n, null> => !!n);
  }
}
