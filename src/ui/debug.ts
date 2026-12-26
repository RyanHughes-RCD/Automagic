import { getItem, kits, styles } from '../sim/content';
import { Fight } from '../sim/fight';
import { buildLoadout, kitWith } from '../sim/loadout';
import { Run } from '../sim/run';
import type { StyleId } from '../sim/types';
import type { Art } from '../render/manifest';
import { h, icon } from './dom';
import { FightPanel } from './fight-panel';
import { RunScreen } from './run-screen';

const MAX_SEED = 999_999;

/** Test fights and seeded runs with a chosen weapon. Never touches the save. */
export class DebugApp {
  private weapon = kits.weapons[0];
  private seed = 1;
  private lowHp = false;

  constructor(private readonly root: HTMLElement, private readonly art: Art, private readonly leave: () => void) { this.showSetup(); }

  private showSetup() {
    const redraw = () => this.showSetup();
    const loadout = buildLoadout(kitWith(this.weapon));
    const input = document.createElement('input');
    Object.assign(input, { type: 'text', inputMode: 'numeric', value: String(this.seed), maxLength: 6, autocomplete: 'off' });
    input.oninput = () => { input.value = input.value.replace(/\D/g, ''); this.seed = Number(input.value || 0); };
    const points = (Object.entries(loadout.stylePoints) as [StyleId, number][]).filter(([, n]) => n > 0).map(([id, n]) => `${styles[id].name} ${n}`).join(', ');

    this.root.replaceChildren(h('section', { class: 'setup' },
      h('header', { class: 'with-back' }, h('button', { label: 'Back', onclick: this.leave }, '‹'), h('h1', null, 'Playtest tools')),
      h('div', { class: 'weapons' }, ...kits.weapons.map((id) => {
        const item = getItem(id);
        return h('button', { class: `card rarity-${item.from}`, pressed: id === this.weapon, onclick: () => { this.weapon = id; redraw(); } },
          icon(this.art, item.icon), h('span', { class: 'words' }, h('b', null, item.name), h('small', null, item.from[0].toUpperCase() + item.from.slice(1))));
      })),
      h('div', { class: 'info' }, h('h2', null, `Fights: ${styles[loadout.style].name}`),
        h('p', { class: 'quiet' }, `${styles[loadout.style].description} (Points: ${points})`),
        ...loadout.spells.map((s) => h('div', { class: 'spell-row' }, icon(this.art, s.icon),
          h('p', null, h('b', null, `${s.name} `), h('span', { class: 'mana' }, `${s.mana} mana`), h('br', null), h('span', { class: 'quiet' }, s.text))))),
      h('div', { class: 'row' }, h('label', { class: 'seed' }, h('span', null, 'Seed'), input),
        h('button', { onclick: () => { this.seed = Math.floor(Math.random() * MAX_SEED) + 1; redraw(); } }, 'Random')),
      h('div', { class: 'row' },
        h('button', { onclick: () => this.testFight() }, 'Test room'),
        h('button', { pressed: this.lowHp, onclick: () => { this.lowHp = !this.lowHp; redraw(); } }, this.lowHp ? 'Test at 35% HP' : 'Test at full HP')),
      h('button', { class: 'primary', onclick: () => this.startRun() }, 'Start a run')));
  }

  private startRun() {
    const run = new Run({ seed: this.seed, kit: kitWith(this.weapon), map: 'forest' });
    this.root.replaceChildren(new RunScreen(this.art, { run }, () => { this.seed = (this.seed % MAX_SEED) + 1; this.showSetup(); }).root);
  }

  private testFight() {
    const panel = new FightPanel(this.art);
    this.root.replaceChildren(panel.root);
    const play = () => panel.start(new Fight({ seed: this.seed, kit: kitWith(this.weapon), startHpShare: this.lowHp ? 0.35 : 1 }), {
      caption: `Seed ${this.seed}`,
      buttons: [
        { text: 'Setup', onclick: () => { panel.stop(); this.showSetup(); } },
        { text: 'Restart', onclick: play },
        { text: 'Next seed', onclick: () => { this.seed = (this.seed % MAX_SEED) + 1; play(); } },
      ],
    });
    play();
  }
}
