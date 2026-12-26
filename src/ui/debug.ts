import { getItem, kits, styles, TICK_MS } from '../sim/content';
import { Fight, summarise } from '../sim/fight';
import { buildLoadout, kitWith } from '../sim/loadout';
import type { StyleId } from '../sim/types';
import { spellReady } from '../sim/wizard';
import { ArenaView } from '../render/arena';
import type { Art } from '../render/manifest';

const SPEEDS = [1, 2, 4];
const MAX_SEED = 999_999;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/** Milestone 1's only screen: a setup panel, and the arena it starts. Milestone 3 replaces the setup panel. */
export class DebugApp {
  private weapon = kits.weapons[0];
  private seed = 1;
  private lowHp = false;
  private speed = 1;
  private paused = false;
  private fight: Fight | null = null;
  /** Real time not yet simulated, in fight ms. */
  private ahead = 0;
  private last = 0;
  private readonly view: ArenaView;
  private readonly setup = el('section', 'setup');
  private readonly play = el('section', 'play');
  private updateHud: () => void = () => {};

  constructor(root: HTMLElement, private readonly art: Art) {
    const canvas = el('canvas');
    this.view = new ArenaView(canvas, art);
    root.replaceChildren(this.setup, this.play);
    this.buildPlay(canvas);
    this.showSetup();
    requestAnimationFrame((t) => this.frame(t));
  }

  // --- Setup panel ---------------------------------------------------------

  private showSetup() {
    this.fight = null;
    this.play.hidden = true;
    this.setup.hidden = false;
    this.drawSetup();
  }

  private drawSetup() {
    const loadout = buildLoadout(kitWith(this.weapon));
    const header = el('header');
    header.append(el('h1', '', 'Automagic'), el('p', 'quiet', 'Milestone 1 test arena · Easy Forest'));

    const weapons = el('div', 'weapons');
    for (const id of kits.weapons) {
      const item = getItem(id);
      const card = el('button', `card rarity-${item.from}`);
      card.setAttribute('aria-pressed', String(id === this.weapon));
      const words = el('span', 'words');
      words.append(el('b', '', item.name), el('small', '', `${item.from[0].toUpperCase()}${item.from.slice(1)}`));
      card.append(this.icon(item.icon), words);
      card.onclick = () => { this.weapon = id; this.drawSetup(); };
      weapons.append(card);
    }

    const info = el('div', 'info');
    const points = (Object.entries(loadout.stylePoints) as [StyleId, number][]).filter(([, n]) => n > 0)
      .map(([id, n]) => `${styles[id].name} ${n}`).join(', ');
    info.append(el('h2', '', `Fights: ${styles[loadout.style].name}`), el('p', 'quiet', `${styles[loadout.style].description} (Points: ${points})`));
    for (const spell of loadout.spells) {
      const row = el('div', 'spell-row');
      const words = el('p');
      words.append(el('b', '', `${spell.name} `), el('span', 'mana', `${spell.mana} mana`), el('br'), el('span', 'quiet', spell.text));
      row.append(this.icon(spell.icon), words);
      info.append(row);
    }

    const seedRow = el('div', 'row');
    const label = el('label', 'seed');
    const input = el('input');
    Object.assign(input, { type: 'text', inputMode: 'numeric', value: String(this.seed), maxLength: 6, autocomplete: 'off' });
    input.oninput = () => {
      input.value = input.value.replace(/\D/g, '');
      this.seed = Number(input.value || 0);
    };
    label.append(el('span', '', 'Seed'), input);
    const random = el('button', '', 'Random');
    random.onclick = () => { this.seed = Math.floor(Math.random() * MAX_SEED) + 1; input.value = String(this.seed); };
    const hp = el('button', '', this.lowHp ? 'Start at 35% HP' : 'Start at full HP');
    hp.setAttribute('aria-pressed', String(this.lowHp));
    hp.onclick = () => { this.lowHp = !this.lowHp; this.drawSetup(); };
    seedRow.append(label, random, hp);

    const start = el('button', 'primary', 'Start fight');
    start.onclick = () => this.start();
    this.setup.replaceChildren(header, weapons, info, seedRow, start);
  }

  private icon(id: string) {
    const img = el('img');
    img.src = this.art.get(id).url;
    img.alt = '';
    return img;
  }

  // --- Fight ---------------------------------------------------------------

  private start() {
    this.fight = new Fight({ seed: this.seed, kit: kitWith(this.weapon), startHpShare: this.lowHp ? 0.35 : 1 });
    this.view.reset();
    this.ahead = 0;
    this.paused = false;
    this.setup.hidden = true;
    this.play.hidden = false;
    this.buildHud(this.fight);
    this.view.alignToPixels();
    window.scrollTo(0, 0);
  }

  private readonly hud = el('div', 'hud');
  private readonly banner = el('div', 'banner');
  private readonly controls = el('div', 'controls');

  private buildPlay(canvas: HTMLCanvasElement) {
    const stage = el('div', 'stage');
    this.banner.setAttribute('role', 'status');
    stage.append(canvas, this.banner);

    const speed = el('div', 'row speeds');
    const pause = el('button', '', 'Pause');
    const buttons = SPEEDS.map((s) => el('button', '', `${s}x`));
    const refresh = () => {
      pause.textContent = this.paused ? 'Resume' : 'Pause';
      pause.setAttribute('aria-pressed', String(this.paused));
      buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(SPEEDS[i] === this.speed)));
    };
    pause.onclick = () => { this.paused = !this.paused; refresh(); };
    buttons.forEach((b, i) => { b.onclick = () => { this.speed = SPEEDS[i]; refresh(); }; });
    speed.append(pause, ...buttons);

    const actions = el('div', 'row');
    const setup = el('button', '', 'Setup');
    setup.onclick = () => this.showSetup();
    const restart = el('button', '', 'Restart');
    restart.onclick = () => { this.start(); refresh(); };
    const next = el('button', '', 'Next seed');
    next.onclick = () => { this.seed = (this.seed % MAX_SEED) + 1; this.start(); refresh(); };
    actions.append(setup, restart, next);

    this.controls.append(speed, actions);
    this.play.append(this.hud, stage, this.controls);
    refresh();
  }

  private buildHud(fight: Fight) {
    const { stats, spells, weapon, style } = fight.loadout;
    const bar = (kind: string) => {
      const box = el('div', `bar ${kind}`);
      const fill = el('i'), text = el('span');
      box.append(fill, text);
      return { box, fill, text };
    };
    const hp = bar('hp'), mana = bar('mana');
    const bars = el('div', 'bars');
    bars.append(hp.box, mana.box, el('p', 'quiet', `Seed ${this.seed} · ${styles[style].name} · ${weapon.name}`));

    const slot = (icon: string, title: string) => {
      const box = el('div', 'slot');
      box.title = title;
      const fill = el('i'), text = el('span');
      box.append(this.icon(icon), fill, text);
      return { box, fill, text };
    };
    const spellSlots = spells.map((s) => ({ spell: s, ...slot(s.icon, s.name) }));
    const potionSlots = fight.belt.map((b) => ({ belt: b, ...slot(b.potion.icon, b.potion.name) }));
    const slots = el('div', 'slots');
    slots.append(...spellSlots.map((s) => s.box), ...potionSlots.map((p) => p.box));
    this.hud.replaceChildren(bars, slots);
    this.banner.hidden = true;

    this.updateHud = () => {
      const { wizard } = fight;
      // Never show 0 HP while the wizard is alive.
      const shownHp = wizard.alive ? Math.max(1, Math.round(wizard.hp)) : 0;
      hp.fill.style.width = `${(100 * wizard.hp) / wizard.maxHp}%`;
      hp.text.textContent = `HP ${shownHp} / ${wizard.maxHp}${wizard.shield > 0 ? `  +${Math.round(wizard.shield)} shield` : ''}`;
      mana.fill.style.width = `${(100 * fight.mana) / stats.maxMana}%`;
      mana.text.textContent = `Mana ${Math.floor(fight.mana)} / ${stats.maxMana}`;
      for (const s of spellSlots) {
        s.fill.style.height = `${100 - Math.min(100, (100 * fight.mana) / s.spell.mana)}%`;
        s.text.textContent = String(s.spell.mana);
        s.box.classList.toggle('ready', spellReady(fight, s.spell));
      }
      for (const p of potionSlots) {
        p.fill.style.height = p.belt.charges ? '0%' : '100%';
        p.text.textContent = `x${p.belt.charges}`;
        p.box.classList.toggle('ready', p.belt.charges > 0);
      }
      if (fight.outcome && this.banner.hidden && this.ahead > 700) {
        const r = summarise(fight);
        this.banner.replaceChildren(
          el('b', '', r.won ? 'Room cleared' : `Killed by ${r.killedBy}`),
          el('span', '', `${r.seconds.toFixed(1)} s · lost ${Math.round(r.hpLost)} HP · ${Math.floor(r.manaAtEnd)} mana left`),
        );
        this.banner.className = `banner ${r.won ? 'won' : 'lost'}`;
        this.banner.hidden = false;
      }
    };
  }

  private frame(time: number) {
    // Cap the gap, so returning from another app doesn't skip the fight.
    const elapsed = Math.min(100, time - this.last);
    this.last = time;
    const { fight } = this;
    if (fight) {
      if (!this.paused) this.ahead += elapsed * this.speed;
      while (!fight.outcome && this.ahead >= TICK_MS) {
        this.ahead -= TICK_MS;
        fight.tick();
      }
      this.view.render(fight, fight.now + this.ahead);
      this.updateHud();
    }
    requestAnimationFrame((t) => this.frame(t));
  }
}
