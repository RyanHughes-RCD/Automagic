import { getEnemy, getItem, tuning } from '../sim/content';
import { spikes } from '../sim/terrain';
import type { Fight } from '../sim/fight';
import { spells as allSpells } from '../sim/content';
import type { FightEvent, Unit, Vec } from '../sim/types';
import type { Art } from './manifest';
import { drawWizard } from './wizard';

export const TILE = 48;
const WIDTH = tuning.arena.width * TILE, HEIGHT = tuning.arena.height * TILE;
const PROJECTILE_MS = 160, VFX_MS = 420, TEXT_MS = 800, LUNGE_MS = 180, CORPSE_MS = 250;
const spellById = new Map(allSpells.map((s) => [s.id, s]));

const FEATURES: Record<string, string> = { '#': 'tile.pillar', '^': 'tile.spikes', O: 'tile.pit', '~': 'tile.bramble', '*': 'tile.crystal' };

interface Effect { start: number; length: number; draw: (progress: number) => void }

/** Draws a fight. Reads the simulation and its events, and never changes either. */
export class ArenaView {
  private readonly ctx: CanvasRenderingContext2D;
  private scale = 0;
  /** Set per map. */
  floor = 'tile.forest-floor';
  private wizardId = 0;
  private outfit = { armour: '', weapon: '' };
  private effects: Effect[] = [];
  private seen = 0;
  private lastHit = new Map<number, number>();
  private lastAttack = new Map<number, number>();
  private died = new Map<number, number>();
  /** Visual positions this frame, so effects follow moving units. */
  private at = new Map<number, Vec>();

  constructor(private readonly canvas: HTMLCanvasElement, private readonly art: Art) {
    this.ctx = canvas.getContext('2d')!;
    canvas.style.width = `${WIDTH}px`;
    canvas.style.height = `${HEIGHT}px`;
    canvas.style.position = 'relative';
    window.addEventListener('resize', () => this.alignToPixels());
  }

  reset() {
    this.effects = [];
    this.seen = 0;
    for (const map of [this.lastHit, this.lastAttack, this.died, this.at]) map.clear();
  }

  /** Centring can leave the canvas between two screen pixels, which blurs every sprite. Nudge it back. */
  alignToPixels() {
    const { style } = this.canvas;
    style.left = style.top = '0px';
    const { left, top } = this.canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    style.left = `${Math.round(left * ratio) / ratio - left}px`;
    style.top = `${Math.round(top * ratio) / ratio - top}px`;
  }

  /** Whole-number scale only, so every sprite pixel covers the same number of screen pixels. */
  private fitToScreen() {
    const scale = Math.max(1, Math.round(window.devicePixelRatio || 1));
    if (scale !== this.scale) {
      this.scale = scale;
      this.canvas.width = WIDTH * scale;
      this.canvas.height = HEIGHT * scale;
    }
    this.ctx.setTransform(scale, 0, 0, scale, 0, 0);
    this.ctx.imageSmoothingEnabled = false;
  }
  private snap(v: number) { return Math.round(v * this.scale) / this.scale; }

  /** `time` is fight time in ms. It runs smoothly between simulation ticks. */
  render(fight: Fight, time: number) {
    this.fitToScreen();
    this.readEvents(fight);
    const { ctx, art } = this;
    // Pillars stand up, so they are drawn in depth order with the units.
    const pillars: Vec[] = [];
    for (let y = 0; y < tuning.arena.height; y++) for (let x = 0; x < tuning.arena.width; x++) {
      art.draw(ctx, this.floor, x * TILE, y * TILE, (x * 7 + y * 5 + x * y) % 4);
      const feature = FEATURES[fight.terrain.at({ x, y })];
      if (feature === 'tile.pillar') pillars.push({ x: x * TILE, y: y * TILE });
      else if (feature) art.draw(ctx, feature, x * TILE, y * TILE, feature === 'tile.spikes' ? ['down', 'warning', 'up'].indexOf(spikes(time).state) : 0);
    }
    for (const p of fight.poisonTiles) art.draw(ctx, 'tile.poison', p.at.x * TILE, p.at.y * TILE);
    this.drawWarnings(fight, time);
    const visible = fight.units.filter((u) => !u.buried && (u.alive || time - (this.died.get(u.id) ?? 0) < CORPSE_MS));
    for (const unit of visible) this.at.set(unit.id, this.position(unit, time));
    visible.sort((a, b) => this.at.get(a.id)!.y - this.at.get(b.id)!.y || a.id - b.id);
    const { armour, weapon } = fight.loadout;
    this.wizardId = fight.wizard.id;
    this.outfit = { armour: armour.id, weapon: weapon.id };
    for (const unit of visible) {
      while (pillars.length && pillars[0].y <= this.at.get(unit.id)!.y) this.drawPillar(pillars.shift()!);
      this.drawUnit(unit, time);
    }
    pillars.forEach((p) => this.drawPillar(p));
    for (const unit of visible) if (unit.alive) this.drawBars(unit, fight, time);
    this.effects = this.effects.filter((e) => time < e.start + e.length);
    for (const e of this.effects) if (time >= e.start) e.draw((time - e.start) / e.length);
  }

  private drawPillar(at: Vec) { this.art.draw(this.ctx, 'tile.pillar', at.x, at.y); }

  /** Marks the tiles a heavy attack is about to hit. */
  private drawWarnings(fight: Fight, time: number) {
    const { ctx } = this;
    for (const unit of fight.units) {
      if (!unit.alive || !unit.windup) continue;
      ctx.fillStyle = `rgba(255, 70, 60, ${0.3 + 0.2 * Math.abs(Math.sin(time / 90))})`;
      for (const t of unit.windup.tiles) ctx.fillRect(t.x * TILE + 2, t.y * TILE + 2, TILE - 4, TILE - 4);
    }
  }

  private position(unit: Unit, time: number): Vec {
    const length = unit.stepEnd - unit.stepStart;
    const p = length > 0 ? Math.min(1, Math.max(0, (time - unit.stepStart) / length)) : 1;
    // Big units are measured from the middle, as if they stood on one tile there.
    const middle = ((unit.size - 1) * TILE) / 2;
    let x = (unit.from.x + (unit.pos.x - unit.from.x) * p) * TILE + middle;
    let y = (unit.from.y + (unit.pos.y - unit.from.y) * p) * TILE + middle;
    const since = time - (this.lastAttack.get(unit.id) ?? -Infinity);
    if (since < LUNGE_MS && unit.range === 1) {
      const reach = Math.sin((since / LUNGE_MS) * Math.PI) * 10;
      x += unit.facing.x * reach;
      y += unit.facing.y * reach;
    }
    return { x: this.snap(x), y: this.snap(y) };
  }

  private drawUnit(unit: Unit, time: number) {
    const { ctx } = this;
    const { x, y } = this.at.get(unit.id)!;
    const since = time - (this.lastAttack.get(unit.id) ?? -Infinity);
    const attacking = since < 320;
    const walking = time < unit.stepEnd;
    const middle = ((unit.size - 1) * TILE) / 2;
    const frame = attacking ? Math.floor(since / 80) : walking || (unit.kind !== 'wizard' && this.art.get(`${unit.art}.walk`).entry.hovers) ? Math.floor(time / 100) : 0;
    if (unit.elite || unit.boss) {
      ctx.strokeStyle = unit.boss ? '#ff3b5c' : '#ff9b3d';
      ctx.lineWidth = 3;
      ctx.beginPath();
      const wide = this.isTall(unit) ? 1.8 : unit.size;
      ctx.ellipse(x + TILE / 2, y + TILE / 2 + 15 * unit.size, 20 * wide, 8 * wide, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.save();
    if (!unit.alive) ctx.globalAlpha = Math.max(0, 1 - (time - this.died.get(unit.id)!) / CORPSE_MS);
    else if (time - (this.lastHit.get(unit.id) ?? -Infinity) < 90) ctx.globalAlpha = 0.45;
    else if (this.isTall(unit) && this.hides(unit)) ctx.globalAlpha = 0.5;
    if (unit.kind === 'wizard') drawWizard(ctx, this.art, this.outfit, x, y, { facing: unit.facing, walk: walking ? time : null, attack: attacking ? since / 320 : null });
    else this.art.draw(ctx, `${unit.art}.${attacking ? 'attack' : 'walk'}`, x - middle, y - middle, frame, unit.facing);
    ctx.restore();
    if (unit.alive && unit.shield > 0) {
      ctx.strokeStyle = '#8fc7ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x + TILE / 2, y + TILE / 2 - 2, 21 * unit.size, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  /** Drawn well above its own tile, like the Elder Stag's antlers. */
  private isTall(unit: Unit) { return unit.kind !== 'wizard' && (this.art.get(`${unit.art}.walk`).entry.offset?.[1] ?? 0) < -24; }

  /** True when the wizard stands behind this unit, so it turns see-through. */
  private hides(unit: Unit) {
    const me = this.at.get(unit.id)!, wizard = this.at.get(this.wizardId);
    return !!wizard && wizard.y < me.y && me.y - wizard.y < TILE * 1.75 && Math.abs(me.x - wizard.x) < TILE;
  }

  private drawBars(unit: Unit, fight: Fight, time: number) {
    const { ctx } = this;
    const { x, y } = this.at.get(unit.id)!;
    const width = 32 * unit.size, left = x + (TILE - width) / 2, lift = unit.kind === 'wizard' ? 0 : Math.min(0, (this.art.get(`${unit.art}.walk`).entry.offset?.[1] ?? 0) + 8);
    const top = Math.max(1, y + 1 - ((unit.size - 1) * TILE) / 2 + lift);
    ctx.fillStyle = '#0c1012';
    ctx.fillRect(left - 1, top - 1, width + 2, 5);
    ctx.fillStyle = unit.kind === 'enemy' ? '#e3574f' : unit.kind === 'summon' ? '#6fe3c1' : '#7ddc6a';
    ctx.fillRect(left, top, this.snap((width * unit.hp) / unit.maxHp), 3);
    if (unit.shield > 0) {
      ctx.fillStyle = '#8fc7ff';
      ctx.fillRect(left, top + 2, this.snap(Math.min(width, (width * unit.shield) / unit.maxHp)), 1);
    }
    const icons: string[] = [];
    if (unit.shield > 0) icons.push('status.shield');
    if (unit.stunnedUntil > Math.max(time, fight.now)) icons.push('status.stun');
    if (unit.frozenUntil > fight.now) icons[icons.length - 1] = 'status.freeze';
    if (unit.poison) icons.push('status.poison');
    if (unit.burn) icons.push('status.burn');
    if (fight.isSlowed(unit)) icons.push('status.slow');
    if (unit.rootedUntil > fight.now) icons.push('status.root');
    const first = x + TILE / 2 - icons.length * 8, row = Math.max(0, top - 17);
    icons.forEach((id, i) => {
      this.art.draw(ctx, id, this.snap(first + i * 16), row);
      if (id !== 'status.burn') return;
      ctx.font = '700 10px ui-rounded, system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#0c1012';
      ctx.strokeText(String(unit.burn!.stacks), first + i * 16 + 17, row + 16);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(String(unit.burn!.stacks), first + i * 16 + 17, row + 16);
    });
  }

  // --- Effects from simulation events --------------------------------------

  private readEvents(fight: Fight) {
    for (; this.seen < fight.events.length; this.seen++) this.readEvent(fight, fight.events[this.seen]);
  }

  private readEvent(fight: Fight, e: FightEvent) {
    const wizard = fight.wizard;
    switch (e.type) {
      case 'attack':
        this.lastAttack.set(e.unit, e.t);
        if (e.unit === wizard.id) this.projectile(fight, e.t, e.target);
        else if (fight.units[e.unit].kind === 'enemy') this.projectile(fight, e.t, e.target, e.unit);
        break;
      case 'cast': {
        this.lastAttack.set(wizard.id, e.t);
        const spell = spellById.get(e.spell)!;
        if (e.spell === 'chain-lightning') this.lightning(e.t, [wizard.id, ...e.targets]);
        else if (spell.target === 'enemy-in-range') for (const id of e.targets) this.projectile(fight, e.t, id);
        for (const id of e.targets) this.vfx(e.t, spell.vfx, () => this.at.get(id));
        if (!e.targets.length || spell.role === 'control') this.vfx(e.t, spell.vfx, () => ({ x: e.at.x * TILE, y: e.at.y * TILE }));
        this.text(e.t, () => this.at.get(wizard.id), spell.name, '#ffe9a8', -14);
        break;
      }
      case 'hit':
        this.lastHit.set(e.target, e.t);
        // Lands on the unit's tile even if the unit dies.
        if (e.absorbed > 0) this.text(e.t, () => this.at.get(e.target), `(${Math.round(e.absorbed) || '<1'})`, '#8fc7ff', 0, -10);
        if (e.hpLost > 0) {
          const mine = fight.units[e.target].kind !== 'enemy';
          this.text(e.t, () => this.at.get(e.target), `${Math.round(e.hpLost) || '<1'}${e.crit ? '!' : ''}`, mine ? '#ff8d85' : e.crit ? '#ffd23e' : '#ffffff', 0, e.absorbed > 0 ? 10 : 0);
        }
        break;
      case 'death': this.died.set(e.unit, e.t); break;
      case 'pit': this.text(e.t, () => ({ x: e.at.x * TILE, y: e.at.y * TILE }), 'Pit!', '#ffd23e', 0); break;
      case 'blast':
        this.vfx(e.t, 'vfx.solar-flare', () => ({ x: e.at.x * TILE, y: e.at.y * TILE }));
        this.text(e.t, () => ({ x: e.at.x * TILE, y: e.at.y * TILE }), 'Crash!', '#e6b0ff', 0);
        break;
      case 'surface': this.text(e.t, () => this.at.get(e.unit), 'Surfaces!', '#ffd23e', -14); break;
      case 'proc': this.text(e.t, () => this.at.get(e.unit), e.text.toUpperCase(), '#ffd23e', -28); break;
      case 'heal': if (e.amount >= 1 && !fight.belt.some((b) => b.potion.name === e.by)) this.text(e.t, () => this.at.get(e.unit), `${e.by.toUpperCase()} +${Math.round(e.amount)}`, '#7ddc6a', -6); break;
      case 'charge':
        this.lastAttack.set(e.unit, e.t);
        this.text(e.t, () => this.at.get(e.unit), e.stunned ? 'Stunned!' : fight.units[e.unit].behaviour?.slam ? 'Slam!' : 'Charge!', '#ffd23e', -14);
        break;
      case 'potion': this.text(e.t, () => this.at.get(wizard.id), `Potion +${Math.round(e.healed)}`, '#7ddc6a', -28); break;
      default: break;
    }
  }

  private projectile(fight: Fight, start: number, target: number, source = fight.wizard.id) {
    const unit = fight.units[source];
    const id = unit.kind === 'enemy' ? getEnemy(unit.defId).behaviour.projectile : getItem(fight.loadout.weapon.id).projectile;
    if (!id) return;
    this.effects.push({ start, length: PROJECTILE_MS, draw: (p) => {
      const a = this.at.get(source), b = this.at.get(target);
      if (a && b) this.art.draw(this.ctx, id, this.snap(a.x + (b.x - a.x) * p + 16), this.snap(a.y + (b.y - a.y) * p + 14));
    } });
  }

  private vfx(start: number, id: string, where: () => Vec | undefined) {
    this.effects.push({ start, length: VFX_MS, draw: (p) => {
      const at = where();
      if (at) this.art.draw(this.ctx, id, at.x, at.y, Math.min(3, Math.floor(p * 4)));
    } });
  }

  private lightning(start: number, chain: number[]) {
    this.effects.push({ start, length: 260, draw: (p) => {
      const { ctx } = this;
      const points = chain.map((id) => this.at.get(id)).filter((v) => !!v);
      ctx.strokeStyle = p < 0.5 ? '#ffffff' : '#7fd4ff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      points.forEach((point, n) => {
        const x = point.x + 24, y = point.y + 22;
        if (!n) { ctx.moveTo(x, y); return; }
        const from = points[n - 1];
        for (let k = 1; k <= 4; k++) {
          const jag = k === 4 ? 0 : (k % 2 ? 7 : -7) * (Math.floor(p * 6) % 2 ? 1 : -1);
          ctx.lineTo(from.x + 24 + ((x - from.x - 24) * k) / 4 + jag, from.y + 22 + ((y - from.y - 22) * k) / 4 + jag);
        }
      });
      ctx.stroke();
    } });
  }

  private text(start: number, where: () => Vec | undefined, text: string, color: string, dy: number, dx = 0) {
    let fixed: Vec | undefined;
    this.effects.push({ start, length: TEXT_MS, draw: (p) => {
      fixed ??= where();
      if (!fixed) return;
      const { ctx } = this;
      ctx.font = '700 13px ui-rounded, system-ui, sans-serif';
      ctx.textAlign = 'center';
      const half = ctx.measureText(text).width / 2 + 3;
      const x = Math.min(WIDTH - half, Math.max(half, fixed.x + TILE / 2 + dx));
      const y = Math.max(14, fixed.y + 14 + dy - p * 18);
      ctx.globalAlpha = Math.min(1, (1 - p) * 3);
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#0c1012';
      ctx.strokeText(text, x, y);
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
      ctx.globalAlpha = 1;
    } });
  }
}
