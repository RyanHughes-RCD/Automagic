import { tuning } from './content';
import { add, DIRECTIONS } from './grid';
import type { Vec } from './types';

export type SpikeState = 'down' | 'warning' | 'up';
const { downSeconds, warnSeconds, upSeconds } = tuning.terrain.spikes;
const DOWN = downSeconds * 1000, WARN = DOWN + warnSeconds * 1000, CYCLE = WARN + upSeconds * 1000;

/** Every trap in a room shares one clock. `cycle` tells one rise from the next. */
export function spikes(time: number): { state: SpikeState; cycle: number } {
  const phase = time % CYCLE;
  return { state: phase < DOWN ? 'down' : phase < WARN ? 'warning' : 'up', cycle: Math.floor(time / CYCLE) };
}

/** A room's fixed features. `.` floor, `#` pillar, `^` spikes, `O` pit, `~` brambles, `*` unstable crystal. */
export class Terrain {
  private readonly rows: string[];
  constructor(rows: string[]) { this.rows = [...rows]; }
  at(v: Vec): string { return this.rows[v.y]?.[v.x] ?? '#'; }
  walkable(v: Vec) { const t = this.at(v); return t !== '#' && t !== 'O' && t !== '*'; }
  /** Turns a feature into plain floor. */
  clear(v: Vec) { this.rows[v.y] = this.rows[v.y].slice(0, v.x) + '.' + this.rows[v.y].slice(v.x + 1); }

  /** Whether a projectile can fly between two tile centres. Only pillars stop it. */
  clearShot(a: Vec, b: Vec): boolean { return this.crossed(a, b, '#').length === 0; }
  /** Tiles of one kind between two tile centres. */
  crossed(a: Vec, b: Vec, kind: string): Vec[] {
    const found: Vec[] = [];
    const steps = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) * 4;
    for (let i = 1; i < steps; i++) {
      const x = a.x + ((b.x - a.x) * i) / steps, y = a.y + ((b.y - a.y) * i) / steps;
      // Clipping the very edge of a pillar is allowed.
      const near = { x: Math.round(x), y: Math.round(y) };
      if (this.at(near) !== kind || Math.abs(x - near.x) >= 0.45 || Math.abs(y - near.y) >= 0.45) continue;
      if (!found.some((f) => f.x === near.x && f.y === near.y)) found.push(near);
    }
    return found;
  }
  /** Tiles from `from` in a direction, until a wall, pillar or pit. */
  line(from: Vec, dir: Vec): { tiles: Vec[]; stoppedBy: string } {
    const tiles: Vec[] = [];
    let at = add(from, dir);
    while (this.walkable(at)) { tiles.push(at); at = add(at, dir); }
    const outside = this.rows[at.y]?.[at.x] === undefined;
    return { tiles, stoppedBy: outside ? 'wall' : this.at(at) };
  }
  neighbours(v: Vec) { return DIRECTIONS.map((d) => add(v, d)).filter((n) => this.walkable(n)); }
}
