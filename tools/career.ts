/** Whole careers from a new save: npm run sim:career -- --players 20 --runs 40. Shows how fast losses are recovered. */
import { parseArgs } from 'node:util';
import { Game, newSave, SLOTS } from '../src/game/state';
import { baseRules, branches, getItem, getNode, lootRules, skillNodes, type Difficulty } from '../src/sim/content';
import { buildLoadout } from '../src/sim/loadout';
import { yardReport } from '../src/sim/yard';
import { careful } from '../src/sim/autopath';

const { values } = parseArgs({ options: { players: { type: 'string', default: '20' }, runs: { type: 'string', default: '40' } } });
const players = Number(values.players), runs = Number(values.runs);
const every = Math.max(1, Math.floor(runs / 8));
const rows: { extracted: number; points: number; rating: number; dust: number; gear: number; hard: number }[] = Array.from({ length: Math.ceil(runs / every) }, () => ({ extracted: 0, points: 0, rating: 0, dust: 0, gear: 0, hard: 0 }));
let losses = 0, recovered = 0, worst = 0;

/** A middling player: wears what tests best, takes the nearest skill, pushes only when healthy. */
for (let p = 1; p <= players; p++) {
  const game = new Game(newSave(p * 7919));
  let clock = 0, sinceLoss = 0, streak = 0;
  const branch = branches[p % 5].id;
  for (let n = 0; n < runs; n++) {
    for (const slot of SLOTS) {
      const score = (uid: number | null) => {
        const before = game.save.worn[slot]; game.save.worn[slot] = uid;
        const kit = game.kit(), { stats } = buildLoadout(kit), dps = yardReport(kit, 'thornling').damagePerSecond;
        game.save.worn[slot] = before;
        return dps * stats.maxHp * (1 + stats.armour / 100);
      };
      const best = [null, ...game.save.gear.filter((g) => getItem(g.item).slot === slot).map((g) => g.uid)].map((uid) => [uid, score(uid)] as const).sort((a, b) => b[1] - a[1])[0];
      game.equip(slot, best[0]);
    }
    for (const node of [...skillNodes].sort((a, b) => Number(b.branch === branch) - Number(a.branch === branch) || a.tier - b.tier)) if (getNode(node.id).kind !== 'keystone') game.learn(node.id);
    const threat = game.kitRating, difficulty: Difficulty = threat >= 32 ? 'hard' : threat >= 20 ? 'medium' : 'easy';
    const run = game.startRun({ map: n % 2 && threat >= 16 ? 'mines' : 'forest', difficulty: n % 2 && threat < 30 ? 'easy' : difficulty, contract: 0 });
    while (run.phase !== 'dead' && run.phase !== 'extracted') {
      if (run.phase === 'fight') run.finishFight();
      else if (run.phase === 'gate') run.choose(run.carry.hp / run.loadout.stats.maxHp > 0.65 && !run.atBoss ? 'push' : 'extract');
      else run.choose({ door: careful(run) });
    }
    const won = run.phase === 'extracted';
    clock += 6 * 60_000;
    game.finishRun();
    while (game.save.unpack?.gear.length) { if (game.freeSlots > 0) game.keepGear(0); else { game.scrapDrop(0); } }
    while (game.save.unpack?.potions.length) { if (game.freeShelf > 0) game.keepPotion(0); else game.leavePotion(0); }
    if (game.save.unpack) game.closeUnpack();
    if (game.freeSlots < 3) for (const g of [...game.save.gear].filter((x) => !game.isWorn(x.uid)).sort((a, b) => lootRules.itemRating[a.rarity] - lootRules.itemRating[b.rarity]).slice(0, 3)) game.scrap(g.uid);
    for (const s of baseRules.stations) { game.openCraft(s.id, clock); game.upgradeStation(s.id); const t = game.targets(s.id); game.startCraft(s.id, t[Math.min(1, t.length - 1)], clock); }
    // Recovery: runs until the first extraction after a death.
    if (!won) { losses++; streak++; worst = Math.max(worst, streak); sinceLoss = 1; } else { if (sinceLoss) recovered++; sinceLoss = 0; streak = 0; }
    const row = rows[Math.floor(n / every)];
    row.extracted += won ? 1 : 0; row.points += game.save.xp.points; row.rating += threat; row.dust += game.save.bank.dust; row.gear += game.save.gear.length; row.hard += run.difficulty === 'easy' ? 0 : 1;
  }
}
const count = players * every;
console.log('Runs      Extracted  Skill points  Kit rating  Dust  Items  Above Easy');
rows.forEach((r, i) => console.log(`${String(i * every + 1).padStart(3)}-${String((i + 1) * every).padEnd(5)} ${`${Math.round((100 * r.extracted) / count)}%`.padStart(8)} ${(r.points / count).toFixed(1).padStart(12)} ${(r.rating / count).toFixed(0).padStart(11)} ${(r.dust / count).toFixed(0).padStart(6)} ${(r.gear / count).toFixed(1).padStart(6)} ${`${Math.round((100 * r.hard) / count)}%`.padStart(10)}`));
console.log(`${losses} deaths. ${Math.round((100 * recovered) / Math.max(1, losses))}% were followed by an extraction before another death. Longest losing streak: ${worst}.`);
