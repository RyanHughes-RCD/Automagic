import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { enemies, getEnemy, items, layouts, potions, spells, summons, tuning } from '../src/sim/content';
import { spend } from '../src/sim/fight';
import { firstStep, same } from '../src/sim/grid';
import type { ArtManifest } from '../src/render/manifest';

const root = resolve(import.meta.dirname, '../assets');
const manifest = JSON.parse(readFileSync(resolve(root, 'manifest.json'), 'utf8')) as ArtManifest;
const ids = new Set(manifest.assets.map((a) => a.id));

describe('rooms', () => {
  for (const layout of layouts) for (const formation of layout.formations) {
    it(`${layout.id} / ${formation.id} fits the arena, spends each budget and leaves a safe route`, () => {
      const { width, height } = tuning.arena;
      expect(layout.tiles.length).toBe(height);
      for (const row of layout.tiles) expect(row).toMatch(new RegExp(`^[.#^O~*]{${width}}$`));
      // 10, 12 and 14 are the Easy, Medium and Hard budgets.
      if (layout.kind === 'room') for (const budget of [10, 12, 14]) {
        expect(spend(formation.enemies, budget).reduce((sum, [id]) => sum + getEnemy(id).cost, 0)).toBe(layout.maps.includes('mines') ? budget - (budget % 4) : budget);
      }
      const spots = [layout.wizard, ...formation.enemies.map(([, x, y]) => [x, y])].map(([x, y]) => ({ x, y }));
      expect(new Set(spots.map((s) => `${s.x},${s.y}`)).size).toBe(spots.length);
      const isOpen = (v: { x: number; y: number }) => '.~'.includes(layout.tiles[v.y]?.[v.x] ?? '#');
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        if (Math.abs(x - spots[0].x) <= 1 && Math.abs(y - spots[0].y) <= 1) expect('.#').toContain(layout.tiles[y][x]);
      }
      for (const enemy of spots.slice(1)) {
        expect(isOpen(enemy)).toBe(true);
        expect(firstStep(spots[0], (v) => same(v, enemy), isOpen)).not.toBeNull();
      }
    });
  }
});

describe('art', () => {
  it('has a manifest entry for every ID the data uses', () => {
    const used = [
      ...items.flatMap((i) => [i.icon, i.projectile]), ...spells.flatMap((s) => [s.icon, s.vfx]), ...potions.map((p) => p.icon),
      ...items.filter((i) => i.slot === 'armour').map((i) => `wizard.${i.id}`), ...items.filter((i) => i.slot === 'weapon').map((i) => `held.${i.id}`),
      ...[...enemies.map((e) => e.art), ...summons.map((s) => s.art)].flatMap((a) => [`${a}.walk`, `${a}.attack`]),
      'tile.forest-floor', 'status.stun', 'status.shield',
    ].filter((id) => !!id);
    expect(used.filter((id) => !ids.has(id!))).toEqual([]);
  });
  it('uses each ID and file once', () => {
    expect(ids.size).toBe(manifest.assets.length);
    expect(new Set(manifest.assets.map((a) => a.file)).size).toBe(manifest.assets.length);
  });
  it('knows where every hand and grip is', () => {
    for (const a of manifest.assets) {
      if (a.type === 'worn-armour') { expect(a.hands).toHaveLength(4); for (const v of a.hands!.flat()) expect(v >= 0 && v < 48).toBe(true); }
      if (a.type === 'held-weapon') { expect(a.grip![0]).toBeLessThan(a.frameWidth); expect(a.hold).toBeDefined(); }
    }
  });
  it.each(manifest.assets.map((a) => [a.id, a] as const))('%s has a prompt and a sheet of the right size', (_, a) => {
    const png = readFileSync(resolve(root, a.file));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([a.frameWidth * a.frames, a.frameHeight * (a.directions?.length ?? 1)]);
    expect(a.prompt.length).toBeGreaterThan(20);
    expect(['placeholder', 'final']).toContain(a.status);
  });
});
