import { hazards, Run, type Door, type DoorKind } from '../sim/run';
import type { Art } from '../render/manifest';
import { h, icon } from './dom';
import { FightPanel } from './fight-panel';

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
const HAZARDS: Record<string, string> = { '#': 'hazard.pillar', '^': 'hazard.spikes', O: 'hazard.pit', '~': 'hazard.bramble' };

/** Doors, gates and the recap around each fight. `onChange` fires after every room and decision. */
export class RunScreen {
  readonly root = h('section', { class: 'run' });
  private readonly between = h('div', { class: 'between' });
  private readonly panel: FightPanel;

  constructor(private readonly art: Art, private readonly run: Run, private readonly done: () => void, private readonly onChange: () => void = () => {}) {
    this.panel = new FightPanel(art);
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
        caption: `Room ${run.cleared + 1} of ${run.totalRooms}`, buttons: [],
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
    const { materials, dust, cores } = this.run.loot;
    return `${materials} materials, ${dust} dust${cores ? `, ${cores} boss core${cores > 1 ? 's' : ''}` : ''}`;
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
        h('p', { class: 'quiet' }, `Room ${run.cleared + 1} of ${run.totalRooms} · ${left === 1 ? 'last room before' : `${left} rooms to`} the ${run.cleared + left === run.totalRooms ? 'end' : 'gate'}`)),
      this.vitals(), this.lastRoom(),
      h('div', { class: 'doors' }, ...run.doors.map((door, i) => {
        const info = DOORS[door.hidden ? 'unknown' : door.kind];
        return h('button', { class: 'card', onclick: () => this.choose({ door: i }) }, this.doorIcon(door),
          h('span', { class: 'words' }, h('b', null, info.name), h('small', { class: 'quiet' }, info.text)),
          h('span', { class: 'hazards' }, ...this.hazardIcons(door)));
      })),
      step + 1 < run.roomsPerStretch && h('div', { class: 'ahead' }, h('h2', null, 'After this room'), this.map(run.stretch.slice(step + 1))),
      h('p', { class: 'quiet' }, `At risk: ${this.lootText()}`),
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
      h('header', null, h('h1', null, run.atBoss ? 'The boss has fallen' : `Gate ${run.cleared / run.roomsPerStretch} is open`),
        h('p', { class: 'quiet' }, run.atBoss ? 'Nothing left here can stop you.' : `Push, and there’s no way out for ${run.roomsPerStretch} rooms.`)),
      this.vitals(), this.lastRoom(),
      h('div', { class: 'risk' }, h('h2', null, 'Lost if you die'),
        h('p', null, [weapon, armour, ring].map((i) => i.name).join(', ')),
        h('p', null, potions.map((p, i) => `${p.name} (${run.carry.charges[i]} left)`).join(', ')),
        h('p', null, this.lootText())),
      !run.atBoss && h('div', { class: 'ahead' }, h('h2', null, 'Next stretch'), this.map(run.stretch)),
      h('div', { class: 'decide' },
        h('button', { class: run.atBoss ? 'primary' : 'extract', onclick: () => this.choose('extract') }, h('b', null, 'Extract'), h('small', null, 'Go home and keep everything')),
        !run.atBoss && h('button', { class: 'primary', onclick: () => this.choose('push') }, h('b', null, 'Push on'), h('small', null, 'More loot, no way back'))),
    ].filter((n): n is HTMLElement => !!n);
  }

  private recap() {
    const { run } = this;
    const won = run.phase === 'extracted';
    const maxHp = run.loadout.stats.maxHp;
    return [
      h('header', null, h('h1', null, won ? 'You made it out' : `Killed by ${run.killedBy}`),
        h('p', { class: 'quiet' }, `${run.cleared} of ${run.totalRooms} rooms cleared · seed ${run.config.seed}`)),
      h('p', { class: won ? 'last' : 'last bad' }, won ? `Kept ${this.lootText()}` : `Lost the kit and ${this.lootText()}`),
      h('ol', { class: 'log' }, ...run.log.map((r) => {
        const fill = h('i', null);
        fill.style.width = `${Math.max(0, Math.min(100, (100 * r.hpAfter) / maxHp))}%`;
        return h('li', null, h('b', null, `${r.room}. ${r.kind === 'mimic' ? 'Mimic' : DOORS[r.kind].name}`), h('span', { class: 'bar hp' }, fill, h('span', null, `${r.hpAfter > 0 ? Math.max(1, Math.round(r.hpAfter)) : 0} HP`)));
      })),
      h('button', { class: 'primary', onclick: this.done }, 'Done'),
    ];
  }
}
