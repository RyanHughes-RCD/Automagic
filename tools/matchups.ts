/** Matched kits on every map: npm run sim:matchups -- --difficulty medium --rarity rare --runs 200 */
import { parseArgs } from 'node:util';
import testKits from '../data/test-kits.json';
import { getItem, maps, RARITIES, tuning, type Difficulty } from '../src/sim/content';
import { freshPotion, plainGear, type Kit } from '../src/sim/loadout';
import { Rng } from '../src/sim/rng';
import { bonusRules } from '../src/sim/content';
import type { Gear, Rarity, StatId } from '../src/sim/types';
import { playRun } from './run-report';

const { values } = parseArgs({ options: {
  difficulty: { type: 'string', default: 'medium' }, rarity: { type: 'string', default: 'rare' }, runs: { type: 'string', default: '200' },
  kit: { type: 'string' }, map: { type: 'string' }, points: { type: 'string', default: '10' }, potions: { type: 'string', default: 'minor-health,minor-health' }, path: { type: 'string', default: 'random' }, bosses: { type: 'string', default: '3' },
} });
const runs = Number(values.runs), difficulty = values.difficulty as Difficulty, rarity = values.rarity as Rarity;
if (!(difficulty in tuning.difficulty) || !RARITIES.includes(rarity) || !(runs > 0)) { console.error('Unknown difficulty, rarity or run count'); process.exit(1); }

function gear(id: string, rng: Rng): Gear {
  const floor = getItem(id).from;
  const tier = RARITIES[Math.max(RARITIES.indexOf(floor), RARITIES.indexOf(rarity))];
  const stats = Object.keys(bonusRules.rolls) as StatId[];
  const bonuses = Array.from({ length: bonusRules.count[tier] }, () => stats.splice(Math.floor(rng.next() * stats.length), 1)[0])
    .map((stat) => ({ stat, value: Math.round((bonusRules.rolls[stat][0] + bonusRules.rolls[stat][1]) / 2) }));
  return { ...plainGear(id, tier), bonuses };
}

const percent = (n: number) => `${Math.round((100 * n) / runs)}%`.padStart(5);
console.log(`${difficulty}, ${rarity} kits, ${values.points} skill points, ${runs} runs each, always pushing (gate 1, gate 2, boss 1, 2, 3; HP lost and seconds per fight)`);
for (const k of testKits.filter((t) => !values.kit || values.kit.split(',').includes(t.id))) {
  const nodes = k.skills.slice(0, Number(values.points));
  const skills = { skills: nodes, learned: nodes.includes(`learn-${k.learned}`) ? k.learned : null };
  const row = maps.filter((m) => !values.map || m.id === values.map).map((map) => {
    const { roomsPerStretch: s } = tuning.difficulty[difficulty];
    const marks = [s, 2 * s, 3 * s, 6 * s, 9 * s], reached = marks.map(() => 0);
    let lost = 0, fights = 0, seconds = 0;
    const killers: Record<string, number> = {};
    for (let seed = 1; seed <= runs; seed++) {
      const rng = new Rng(seed);
      const kit: Kit = { weapon: gear(k.weapon, rng), armour: gear(k.armour, rng), ring: gear(k.ring, rng), potions: values.potions!.split(',').map((p) => freshPotion(p)), ...skills };
      const run = playRun(kit, seed, values.path as 'random', { map: map.id, difficulty, bosses: Number(values.bosses) });
      marks.forEach((m, i) => { if (run.cleared >= m) reached[i]++; });
      for (const r of run.log) if (r.seconds) { fights++; lost += r.hpBefore - r.hpAfter; seconds += r.seconds; }
      if (run.killedBy) killers[run.killedBy.replace('Elite ', '')] = (killers[run.killedBy.replace('Elite ', '')] ?? 0) + 1;
    }
    const top = Object.entries(killers).sort((a, b) => b[1] - a[1])[0];
    return `${map.name.padEnd(6)} ${reached.map(percent).join('')}  ${(lost / fights).toFixed(0).padStart(3)} HP ${(seconds / fights).toFixed(0).padStart(3)} s  ${(top?.[0] ?? '').padEnd(15)}`;
  });
  console.log(`${k.name.padEnd(12)} ${row.join(' | ')}`);
}
