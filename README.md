# Automagic

A pixel-art extraction auto-battler for iPhone 14. Milestones 1 and 2 are built: the combat simulation, and full Easy Forest runs with doors, gates and a boss.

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
| `npm run build` | Type-checks and builds the site into `dist/` |
| `npm run sim` | Plays 1,000 fights per weapon at full HP and again at 35% HP |
| `npm run sim -- --runs` | Plays 1,000 full Easy Forest runs per weapon, always pushing |
| `npm run sim -- --help` | Lists simulator options: `--fights`, `--seed`, `--hp`, `--weapon`, `--path`, `--json` |
| `npm run art:list` | Lists every asset still marked as a placeholder |
| `npm run art:placeholders` | Redraws placeholders. Never touches final art |

## Where things live

- `data/`: items, spells, enemies, rooms, styles and tuning numbers
- `src/sim/`: the combat simulation. It never touches the screen, so the game and simulator share it
- `src/render/`: draws a fight from the simulation's state and event list
- `src/ui/`: the debug screen
- `assets/`: art, loaded by ID through `assets/manifest.json`
- `DECISIONS.md`: how gaps in the design doc were settled

To replace a placeholder, save the new sheet to the same path with the same frame layout, then set its `status` to `final`.

## Deploy

Pushing to `main` tests, builds and deploys to GitHub Pages. This needs one setting first: **Settings > Pages > Source > GitHub Actions**.
