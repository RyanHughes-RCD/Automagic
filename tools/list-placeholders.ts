import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ArtManifest } from '../src/render/manifest';

const file = resolve(import.meta.dirname, '../assets/manifest.json');
const { assets } = JSON.parse(readFileSync(file, 'utf8')) as ArtManifest;
const waiting = assets.filter((a) => a.status === 'placeholder');
for (const a of waiting) {
  const size = `${a.frameWidth}x${a.frameHeight}, ${a.frames} frame(s) x ${a.directions?.length ?? 1} direction(s)`;
  console.log(`${a.id}\n  ${size}  ->  assets/${a.file}\n  ${a.prompt}`);
}
console.log(`\n${waiting.length} of ${assets.length} assets are still placeholders.`);
