# Automagic

A pixel-art extraction auto-battler for iPhone 14. All six milestones are built. The wizard's armour, his weapons, their icons, the summons, the Forest enemies and the Forest scenery have final art, and every other sprite is still a labelled placeholder.

## Run it

```bash
npm install
```

```bash
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm test` | Runs the rules, determinism, data and art checks |
| `npm run build:site` | Builds the site into `docs/`, which GitHub Pages serves |
| `npm run build` | Type-checks and builds the site into `dist/` |
| `npm run sim` | Plays 1,000 fights per weapon at full HP and again at 35% HP |
| `npm run sim -- --runs` | Plays 1,000 full Easy Forest runs per weapon, always pushing |
| `npm run sim:matchups -- --difficulty medium --rarity rare --runs 60` | Plays every matched kit on both maps. Also takes `--kit`, `--map`, `--points`, `--potions`, `--path`, `--bosses` |
| `npm run sim:career -- --players 10 --runs 40` | Plays whole careers from a new save, with looting, crafting and skills |
| `npm run sim -- --help` | Lists simulator options: `--fights`, `--seed`, `--hp`, `--weapon`, `--path`, `--json` |
| `npm run art:list` | Lists every asset still marked as a placeholder |
| `npm run art:placeholders` | Redraws placeholders. Never touches final art |

## Where things live

- `data/`: items, spells, enemies, rooms, skills, base, commentary and tuning numbers
- `src/sim/`: the combat simulation. It never touches the screen, so the game and simulator share it
- `src/render/`: draws a fight from the simulation's state and event list
- `src/game/`: the save file, stash, skills, base and crafting
- `src/ui/`: every screen, sound and commentary
- `assets/`: art, loaded by ID through `assets/manifest.json`
- `DECISIONS.md`: how gaps in the design doc were settled

To replace a placeholder, save the new sheet to the same path with the same frame layout, then set its `status` to `final`.

## Deploy

GitHub Pages serves the committed `docs/` folder, so no workflow is needed. After a change, run the tests, rebuild the site, then commit `docs/` with the rest and push:

```bash
npm test
```

```bash
npm run build:site
```

In **Settings > Pages**, set **Source** to **Deploy from a branch** and pick the branch and `/docs`. Never edit `docs/` by hand: each build replaces it.
