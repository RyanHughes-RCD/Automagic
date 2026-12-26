import data from '../../data/commentary.json';
import { tuning } from '../sim/content';
import type { Fight } from '../sim/fight';
import type { FightEvent } from '../sim/types';

type Moment = keyof typeof data.lines;
/** Later entries give way to earlier ones when several things happen at once. */
const RANK: Moment[] = ['undying', 'low-hp', 'potion', 'boss-half', 'start-boss', 'start-elite', 'pit', 'crystal', 'multi-kill', 'double-cast', 'last-enemy', 'stalemate', 'no-mana-summoner', 'no-mana', 'surrounded', 'summon-died', 'crit'];

/** Turns fight events into one short line at a time. */
export class Commentary {
  private seen = 0;
  private readyAt = 0;
  private said = new Set<Moment>();
  private lastKill = -Infinity;
  constructor(private readonly fight: Fight) {}

  /** A new line, or null if there's nothing worth saying. */
  next(): string | null {
    const { fight } = this;
    const moments = new Set<Moment>();
    for (; this.seen < fight.events.length; this.seen++) this.read(fight.events[this.seen], moments);
    if (this.seen === 0 || fight.now < 300) {
      if (fight.config.room?.kind === 'boss') moments.add('start-boss');
      if (fight.config.room?.kind === 'elite') moments.add('start-elite');
    }
    const { wizard } = fight;
    if (!fight.anySpellAffordable()) moments.add(fight.loadout.spells.some((s) => s.role === 'summon') ? 'no-mana-summoner' : 'no-mana');
    const foes = fight.enemies();
    if (foes.length === 1 && fight.kills > 1) moments.add('last-enemy');
    if (foes.filter((e) => fight.gap(wizard.pos, e) === 1).length >= 3) moments.add('surrounded');
    if (foes.some((e) => e.boss && e.hp < e.maxHp / 2)) moments.add('boss-half');
    if (fight.stalemateMultiplier() > 1) moments.add('stalemate');
    if (fight.now < this.readyAt || fight.outcome) return null;
    const moment = RANK.find((m) => moments.has(m) && !this.said.has(m));
    if (!moment) return null;
    this.said.add(moment);
    this.readyAt = fight.now + data.cooldownSeconds * 1000;
    const lines = data.lines[moment];
    return lines[(fight.config.seed + this.seen) % lines.length];
  }

  private read(e: FightEvent, moments: Set<Moment>) {
    const { fight } = this;
    const kind = 'unit' in e ? fight.units[e.unit].kind : null;
    if (e.type === 'potion') moments.add('potion');
    else if (e.type === 'pit') moments.add('pit');
    else if (e.type === 'blast') moments.add('crystal');
    else if (e.type === 'proc') { if (/Undying/.test(e.text)) moments.add('undying'); if (/Echo|Twinned/.test(e.text)) moments.add('double-cast'); }
    else if (e.type === 'hit') {
      if (e.target === fight.wizard.id && fight.wizard.alive && fight.wizard.hp < fight.wizard.maxHp * tuning.clutchShare) moments.add('low-hp');
      if (e.crit && e.hpLost >= fight.power * 3) moments.add('crit');
    } else if (e.type === 'death' && kind === 'summon' && e.by !== 'time') moments.add('summon-died');
    else if (e.type === 'death' && kind === 'enemy') { if (e.t - this.lastKill < 150) moments.add('multi-kill'); this.lastKill = e.t; }
  }
}
