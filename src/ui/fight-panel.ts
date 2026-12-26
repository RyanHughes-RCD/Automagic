import { styles, TICK_MS, tuning } from '../sim/content';
import { summarise, type Fight } from '../sim/fight';
import { spellReady } from '../sim/wizard';
import { ArenaView } from '../render/arena';
import type { Art } from '../render/manifest';
import { defaultSettings, type Settings } from '../game/state';
import { playEvents } from './audio';
import { Commentary } from './commentary';
import { h, icon } from './dom';

const SPEEDS = [1, 2, 4];
/** Clutch moments play at this share of normal speed, for this long in real time. */
const SLOW = 0.25, SLOW_MS = 1000;
/** Lets the last hit finish drawing before the result covers it. */
const SETTLE_MS = 700;

export interface FightOptions { caption: string; floor?: string; buttons: { text: string; onclick: () => void }[]; onOver?: () => void }

/** Plays one fight: HUD, arena and speed controls. Runs and test fights share it. */
export class FightPanel {
  readonly root = h('section', { class: 'play' });
  /** Covers the arena. Runs put doors and gates here. */
  readonly overlay = h('div', { class: 'overlay' });
  private readonly view: ArenaView;
  private readonly hud = h('div', { class: 'hud' });
  private readonly actions = h('div', { class: 'row' });
  private readonly speedRow = h('div', { class: 'row speeds' });
  /** One line about the fight. */
  private readonly talk = h('p', { class: 'talk' });
  private commentary: Commentary | null = null;
  private heard = 0;
  private slowLeft = 0;
  private speed: number;
  private paused = false;
  private over = false;
  private fight: Fight | null = null;
  private options: FightOptions | null = null;
  /** Fight time not yet simulated, in ms. */
  private ahead = 0;
  private last = 0;
  private updateHud: () => void = () => {};

  constructor(private readonly art: Art, private readonly settings: Settings = { ...defaultSettings }, private readonly onSpeed: () => void = () => {}) {
    this.speed = settings.speed;
    this.talk.setAttribute('aria-live', 'polite');
    const canvas = document.createElement('canvas');
    this.view = new ArenaView(canvas, art);
    this.root.append(this.hud, h('div', { class: 'stage' }, canvas, this.overlay), this.talk, h('div', { class: 'controls' }, this.speedRow, this.actions));
    this.drawSpeeds();
    requestAnimationFrame((t) => this.frame(t));
  }

  start(fight: Fight, options: FightOptions) {
    this.fight = fight;
    this.options = options;
    this.ahead = 0;
    this.heard = this.slowLeft = 0;
    this.commentary = new Commentary(fight);
    this.talk.textContent = '';
    this.over = this.paused = false;
    this.overlay.replaceChildren();
    this.overlay.hidden = true;
    this.view.reset();
    this.view.floor = options.floor ?? 'tile.forest-floor';
    this.drawSpeeds();
    this.buildHud(fight, options.caption);
    this.actions.replaceChildren(...options.buttons.map((b) => h('button', { onclick: b.onclick }, b.text)));
    this.actions.hidden = !options.buttons.length;
    this.view.alignToPixels();
  }

  stop() { this.fight = null; }

  private drawSpeeds() {
    this.speedRow.replaceChildren(
      h('button', { pressed: this.paused, onclick: () => { this.paused = !this.paused; this.drawSpeeds(); } }, this.paused ? 'Resume' : 'Pause'),
      ...SPEEDS.map((s) => h('button', { pressed: s === this.speed, onclick: () => { this.speed = this.settings.speed = s; this.onSpeed(); this.drawSpeeds(); } }, `${s}x`)),
    );
  }

  private buildHud(fight: Fight, caption: string) {
    const { stats, spells, style } = fight.loadout;
    const meter = (parent: string) => {
      const fill = h('i', null), text = h('span', null);
      return { box: h('div', { class: parent }, fill, text), fill, text };
    };
    const slot = (id: string) => {
      const fill = h('i', null), text = h('span', null);
      return { box: h('div', { class: 'slot' }, icon(this.art, id), fill, text), fill, text };
    };
    const hp = meter('bar hp'), mana = meter('bar mana');
    const spellSlots = spells.map((spell) => ({ spell, ...slot(spell.icon) }));
    const potionSlots = fight.belt.map((belt) => ({ belt, ...slot(belt.potion.icon) }));
    this.hud.replaceChildren(
      h('div', { class: 'bars' }, hp.box, mana.box, h('p', { class: 'quiet' }, `${caption} · ${styles[style].name}`)),
      h('div', { class: 'slots' }, ...spellSlots.map((s) => s.box), ...potionSlots.map((p) => p.box)),
    );
    this.updateHud = () => {
      const { wizard } = fight;
      // Never show 0 HP while the wizard is alive.
      const shown = wizard.alive ? Math.max(1, Math.round(wizard.hp)) : 0;
      hp.fill.style.width = `${(100 * wizard.hp) / wizard.maxHp}%`;
      hp.text.textContent = `HP ${shown} / ${wizard.maxHp}${wizard.shield > 0 ? `  +${Math.round(wizard.shield)} shield` : ''}`;
      mana.fill.style.width = `${(100 * fight.mana) / stats.maxMana}%`;
      mana.text.textContent = `Mana ${Math.floor(fight.mana)} / ${stats.maxMana}`;
      for (const s of spellSlots) {
        s.fill.style.height = `${100 - Math.min(100, (100 * fight.mana) / Math.max(1, fight.spellCost(s.spell)))}%`;
        s.text.textContent = String(Math.round(fight.spellCost(s.spell)));
        s.box.classList.toggle('ready', spellReady(fight, s.spell));
      }
      for (const p of potionSlots) {
        p.fill.style.height = p.belt.charges ? '0%' : '100%';
        p.text.textContent = `x${p.belt.charges}`;
        p.box.classList.toggle('ready', p.belt.charges > 0);
      }
    };
    this.updateHud();
  }

  private showResult(fight: Fight) {
    const r = summarise(fight);
    this.overlay.replaceChildren(h('div', { class: `banner ${r.won ? 'won' : 'lost'}` },
      h('b', null, r.won ? 'Room cleared' : `Killed by ${r.killedBy}`),
      h('span', null, `${r.seconds.toFixed(1)} s · lost ${Math.round(r.hpLost)} HP · ${Math.floor(r.manaAtEnd)} mana left`)));
    this.overlay.hidden = false;
  }

  /** A hit that leaves the wizard below 10% HP, a potion, or a falling boss. */
  private isClutch(fight: Fight): boolean {
    if (!this.settings.slowMotion || this.settings.reducedMotion || this.speed > 2) return false;
    const { wizard } = fight;
    for (let i = fight.events.length - 1; i >= 0 && fight.events[i].t === fight.now; i--) {
      const e = fight.events[i];
      if (e.type === 'potion' || (e.type === 'death' && fight.units[e.unit].boss)) return true;
      if (e.type === 'hit' && e.target === wizard.id && e.hpLost > 0 && wizard.alive) {
        const line = wizard.maxHp * tuning.clutchShare;
        if (wizard.hp < line && wizard.hp + e.hpLost >= line) return true;
      }
    }
    return false;
  }

  private frame(time: number) {
    // Cap the gap, so returning from another app doesn't skip the fight.
    const elapsed = Math.min(100, time - this.last);
    this.last = time;
    const { fight } = this;
    if (fight) {
      if (!this.paused) {
        this.ahead += elapsed * this.speed * (this.slowLeft > 0 ? SLOW : 1);
        this.slowLeft -= elapsed;
      }
      while (!fight.outcome && this.ahead >= TICK_MS) {
        this.ahead -= TICK_MS;
        fight.tick();
        if (this.isClutch(fight)) { this.slowLeft = SLOW_MS; break; }
      }
      playEvents(fight, this.heard);
      this.heard = fight.events.length;
      const line = this.commentary?.next();
      if (line) this.talk.textContent = line;
      this.view.render(fight, fight.now + this.ahead);
      this.updateHud();
      if (fight.outcome && !this.over && this.ahead > SETTLE_MS) {
        this.over = true;
        if (this.options?.onOver) this.options.onOver();
        else this.showResult(fight);
      }
    }
    requestAnimationFrame((t) => this.frame(t));
  }
}
