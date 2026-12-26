import { parseArgs } from 'node:util';
import { kits, getItem, styles } from '../src/sim/content';
import { runFight, type FightResult } from '../src/sim/fight';
import { buildLoadout, kitWith } from '../src/sim/loadout';
import { runReport } from './run-report';

const { values } = parseArgs({
  options: {
    fights: { type: 'string', default: '1000' },
    seed: { type: 'string', default: '1' },
    hp: { type: 'string' },
    weapon: { type: 'string' },
    runs: { type: 'boolean', default: false },
    path: { type: 'string', default: 'random' },
    json: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});
if (values.help) {
  console.log(`npm run sim -- [options]
  --fights <n>     fights per weapon (default 1000)
  --seed <n>       first seed; fights use n, n+1, n+2... (default 1)
  --hp <percent>   starting HP. Without it, runs both 100 and 35
  --weapon <id>    one of: ${kits.weapons.join(', ')} (default all)
  --runs           play whole Easy Forest runs, always pushing, instead of single rooms
  --path <policy>  how --runs picks doors: random, or careful (default random)
  --json           print raw numbers`);
  process.exit(0);
}
function wholeNumber(name: string, text: string, min: number, max: number): number {
  const n = Number(text);
  if (!Number.isInteger(n) || n < min || n > max) {
    console.error(`--${name} must be a whole number from ${min} to ${max}`);
    process.exit(1);
  }
  return n;
}
const fights = wholeNumber('fights', values.fights, 1, 1_000_000);
const firstSeed = wholeNumber('seed', values.seed, 0, 4_000_000_000);
const hpLevels = values.hp ? [wholeNumber('hp', values.hp, 1, 100)] : [100, 35];
if (values.weapon && !kits.weapons.includes(values.weapon)) {
  console.error(`Unknown weapon "${values.weapon}". Choose from: ${kits.weapons.join(', ')}`);
  process.exit(1);
}
const weapons = values.weapon ? [values.weapon] : kits.weapons;

const percent = (n: number) => `${(n * 100).toFixed(1)}%`;
function printTable(rows: string[][]) {
  const widths = rows[0].map((_, c) => Math.max(...rows.map((row) => row[c].length)));
  rows.forEach((row, i) => {
    console.log(row.map((cell, c) => cell.padEnd(widths[c])).join('  ').trimEnd());
    if (i === 0) console.log(widths.map((w) => '-'.repeat(w)).join('  '));
  });
}
const mean = (list: number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
const percentile = (list: number[], p: number) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))];

function report(weapon: string, hp: number) {
  const kit = kitWith(weapon);
  const results: FightResult[] = [];
  for (let i = 0; i < fights; i++) results.push(runFight({ seed: firstSeed + i, kit, startHpShare: hp / 100 }).result);
  const deaths = results.filter((r) => !r.won);
  const causes: Record<string, number> = {};
  for (const d of deaths) causes[d.killedBy ?? 'unknown'] = (causes[d.killedBy ?? 'unknown'] ?? 0) + 1;
  const cheapest = Math.min(...buildLoadout(kit).spells.map((s) => s.mana));
  return {
    weapon, style: buildLoadout(kit).style, startHpPercent: hp, fights,
    winRate: (results.length - deaths.length) / results.length,
    averageHpLost: mean(results.map((r) => r.hpLost)),
    p90HpLost: percentile(results.map((r) => r.hpLost), 0.9),
    averageSeconds: mean(results.map((r) => r.seconds)),
    potionRate: results.filter((r) => r.potionsUsed > 0).length / results.length,
    causesOfDeath: causes,
    averageAttackersAtDeath: mean(deaths.map((d) => d.attackersAtEnd)),
    deathsWithoutMana: deaths.length ? deaths.filter((d) => d.manaAtEnd < cheapest).length / deaths.length : 0,
  };
}

if (values.runs) {
  if (values.path !== 'random' && values.path !== 'careful') { console.error('--path must be random or careful'); process.exit(1); }
  const started = weapons.map((w) => runReport(w, values.path as 'random' | 'careful', fights, firstSeed));
  if (values.json) console.log(JSON.stringify(started, null, 2));
  else {
    console.log(`\nEasy Forest, ${fights} runs per weapon, always pushing, ${values.path} doors`);
    printTable([['Weapon', 'Gate 1', 'Gate 2', 'Boss', 'HP lost per fight', 'Fight length', 'Killed by'], ...started.map((r) => [
      getItem(r.weapon).name, percent(r.gate1), percent(r.gate2), percent(r.boss), r.hpLostPerFight.toFixed(1), `${r.secondsPerFight.toFixed(1)} s`,
      Object.entries(r.killedBy).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([by, n]) => `${by} ${percent(n / fights)}`).join(', '),
    ])]);
  }
  process.exit(0);
}

const reports = hpLevels.flatMap((hp) => weapons.map((w) => report(w, hp)));
if (values.json) {
  console.log(JSON.stringify(reports, null, 2));
} else {
  const pct = percent;
  for (const hp of hpLevels) {
    console.log(`\nEasy Forest, one combat room, starting at ${hp}% HP (${fights} fights per weapon, seeds ${firstSeed}-${firstSeed + fights - 1})`);
    const rows = [['Weapon', 'Style', 'Win rate', 'HP lost', 'Worst 10%', 'Length', 'Potion used', 'Cause of death']];
    for (const r of reports.filter((x) => x.startHpPercent === hp)) {
      const deaths = Object.entries(r.causesOfDeath).sort((a, b) => b[1] - a[1]).map(([by, n]) => `${by} x${n}`).join(', ');
      rows.push([
        getItem(r.weapon).name, styles[r.style].name, pct(r.winRate), r.averageHpLost.toFixed(1), `${r.p90HpLost.toFixed(1)}+`,
        `${r.averageSeconds.toFixed(1)} s`, pct(r.potionRate),
        deaths ? `${deaths} (${r.averageAttackersAtDeath.toFixed(1)} attackers, ${pct(r.deathsWithoutMana)} out of mana)` : 'none',
      ]);
    }
    printTable(rows);
  }
  console.log();
}
