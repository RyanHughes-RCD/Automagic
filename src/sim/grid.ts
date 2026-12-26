import type { Vec } from './types';

/** Fixed order, so ties always break the same way. */
export const DIRECTIONS: readonly Vec[] = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }];

export const add = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y });
export const same = (a: Vec, b: Vec) => a.x === b.x && a.y === b.y;
/** Range is counted in steps. */
export const distance = (a: Vec, b: Vec) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
export function directionTo(from: Vec, to: Vec): Vec {
  const dx = to.x - from.x, dy = to.y - from.y;
  return Math.abs(dx) > Math.abs(dy) ? { x: Math.sign(dx), y: 0 } : { x: 0, y: Math.sign(dy) || 1 };
}

/** First step of a shortest path to any tile that satisfies `isGoal`, or null. */
export function firstStep(start: Vec, isGoal: (v: Vec) => boolean, isOpen: (v: Vec) => boolean): Vec | null {
  const key = (v: Vec) => (v.y + 1) * 16 + v.x + 1; // Leaves a one-tile margin around the arena.
  const seen = new Uint8Array(256);
  seen[key(start)] = 1;
  let frontier: { at: Vec; first: Vec | null }[] = [{ at: start, first: null }];
  while (frontier.length) {
    const next: typeof frontier = [];
    for (const { at, first } of frontier) {
      for (const dir of DIRECTIONS) {
        const to = add(at, dir);
        if (seen[key(to)] || !isOpen(to)) continue;
        seen[key(to)] = 1;
        if (isGoal(to)) return first ?? to;
        next.push({ at: to, first: first ?? to });
      }
    }
    frontier = next;
  }
  return null;
}
