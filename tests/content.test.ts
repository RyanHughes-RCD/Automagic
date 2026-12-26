import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { enemies, getEnemy, items, layouts, potions, spells, summons, tuning } from '../src/sim/content';
import { firstStep, same } from '../src/sim/grid';
import type { ArtManifest } from '../src/render/manifest';

const root = resolve(import.meta.dirname, '../assets');
const manifest = JSON.parse(readFileSync(resolve(root, 'manifest.json'), 'utf8')) as ArtManifest;
const ids = new Set(manifest.assets.map((a) => a.id));

describe('rooms', () => {
  for (const layout of layouts) for (const formation of layout.formations) {
    it(`${layout.id} / ${formation.id} fits the arena and spends the Easy budget`, () => {
      const { width, height } = tuning.arena;
      expect(layout.tiles.length).toBe(height);
      // Pillars, spikes and pits arrive in milestone 2.
      for (const row of layout.tiles) expect(row).toMatch(new RegExp(`^\\.{${width}}$`));
      const cost = formation.enemies.reduce((sum, [id]) => sum + getEnemy(id).cost, 0);
      expect(cost).toBe(tuning.difficulty.easy.roomBudget);
      const spots = [layout.wizard, ...formation.enemies.map(([, x, y]) => [x, y])].map(([x, y]) => ({ x, y }));
      expect(new Set(spots.map((s) => `${s.x},${s.y}`)).size).toBe(spots.length);
      const isOpen = (v: { x: number; y: number }) => layout.tiles[v.y]?.[v.x] === '.';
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
      ...['wizard', ...enemies.map((e) => e.art), ...summons.map((s) => s.art)].flatMap((a) => [`${a}.walk`, `${a}.attack`]),
      'tile.forest-floor', 'status.stun', 'status.shield',
    ].filter((id) => !!id);
    expect(used.filter((id) => !ids.has(id!))).toEqual([]);
  });
  it('uses each ID and file once', () => {
    expect(ids.size).toBe(manifest.assets.length);
    expect(new Set(manifest.assets.map((a) => a.file)).size).toBe(manifest.assets.length);
  });
  it.each(manifest.assets.map((a) => [a.id, a] as const))('%s has a prompt and a sheet of the right size', (_, a) => {
    const png = readFileSync(resolve(root, a.file));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([a.frameWidth * a.frames, a.frameHeight * (a.directions?.length ?? 1)]);
    expect(a.prompt.length).toBeGreaterThan(20);
    expect(['placeholder', 'final']).toContain(a.status);
  });
});
