# Decisions

Where the design doc was silent, unclear or contradicted itself, this records what the game does and why. Numbers live in `data/`, so most of these are one-line changes.

## Combat rules

| Topic | Decision | Why |
| --- | --- | --- |
| Rounding damage | Fractions are kept in the simulation. Only the screen rounds, and a living wizard never shows 0 HP. | A Thornling hits for 2. Rounded to whole numbers, 5 Armour would do nothing. |
| Rounding item stats | Base x rarity, rounded to the nearest whole number with halves up. | As the Loot table says. Spellsword's 10 Armour becomes 12 at Uncommon. |
| Timers | A 0.35 s step doesn't fit 0.1 s ticks, so leftover time carries into the next action. | The average stays exact, and Haste always helps. |
| First attack | Units may attack as soon as they are in range. | Simplest reading. |
| Moving and attacking | A unit can't attack during a step. Its tile changes when the step starts. | Two units can never claim one tile. |
| Hits | Attacks and spells land at once. Projectiles are only drawn. | No dodging exists yet. |
| Turn order in a tick | Wizard, then other units in the order they joined. | Fixed order keeps equal seeds equal. |
| Critical hits | Only the wizard's basic attacks and spells. Not summons, enemies or push collisions. | Crit Chance is a wizard stat. |
| Push | Straight away from the wizard. Only the pushed enemy takes collision damage. | The doc doesn't say who is hurt. |
| Stun | Pauses both timers. The 2 s immunity starts when the stun ends. | "Immune for 2 s afterwards." |
| Enemy targets | Most enemies go for the wizard, and hit a summon only when it blocks the way. Spore Toads hit whatever is nearest. | "Rushes the wizard." When everything hit the nearest unit, skeletons made the Skull unbeatable. |
| Patience | A unit that has been ready to attack for 3 s without reaching anyone goes for the nearest target. | Otherwise the Stag and skeletons could circle forever. |
| "Adjacent" | The four tiles one step away. | Range is counted in steps. |
| Stalemate | From 45 s, enemy damage gains 10% of its base each full second, added not compounded. | Simplest reading. |

## Spells and summons

| Topic | Decision |
| --- | --- |
| Skeletons | 0.4 s steps, range 1, no armour, one attack every 2.5 s. The doc gives only HP and damage. |
| Raised position | The free tile beside the wizard that is closest to an enemy. |
| Chain Lightning | Each jump goes to the nearest unhit enemy within 2 tiles, at full damage. |
| Cleave | Spends the whole shield, and adds it to the damage before critical hits and armour. |
| Corpse Burst | Picks the weakest skeleton that has 2 enemies beside it, at any distance from the wizard. |
| Summon kills | Not the wizard's own kills. The Soul Tether effect implies this. |

## Fighting styles

| Topic | Decision |
| --- | --- |
| Spell priority | Each style ranks damage, control and summon spells. Within a kind, a spell with a "when" rule goes first. |
| Cautious mana reserve | Damage spells must leave 30% of Max Mana, but only if the kit has a control spell. |
| Cautious movement | Attacks when ready and retreats only between attacks. Thornlings are faster than the wizard, so constant retreat would mean never attacking. |
| Commander movement | Backs away like Cautious. Advances only behind a summon, or when it can't afford to raise one. |
| Guardian | Shields first. Before enemies arrive it steps to a nearby tile with fewer open sides, then waits there. It walks to enemies that never come. |

## Scope of milestone 1

- **Rarity:** each item is worn at its lowest rarity. Random bonuses are off, which keeps the weapon comparison fair.
- **Status effects:** only stun, shield and push exist, because only they are used. Burn, poison, slow, freeze and root wait for the items that need them.
- **Set bonuses:** not built. No kit here has two items sharing a tag.
- **Spells:** two per wizard. The learned spell needs the skill tree.
- **Low HP option:** the simulator and debug screen can start at 35% HP. A full-HP wizard never needs a potion in one Easy room.

## Milestone 2: Easy Forest

| Topic | Decision |
| --- | --- |
| Doors | Every door in a room leads on to the same next room, so the map is a list of rooms, not a web. |
| Two fights on every route | Two rooms in each stretch offer only fights. |
| Hidden rooms | A "?" stays hidden on the door too. The mimic chance is never shown. |
| Shrines | The boon applies on entry. A run has only two kinds of choice, so there is no accept screen. |
| Formations | Each is a list spent from the front until the budget runs out. One list serves Easy, Medium and Hard. |
| Spikes | All traps in a room share one clock. A unit is hurt once per rise, after armour. Enemies cross lowered spikes. |
| Spore poison | 1 damage a second. Armour applies, shields don't. The doc gives no number. |
| Elder Stag charge | Needs a straight line to its target. It hits everyone on the marked line. Wizards don't dodge. |
| Cover | Cautious and Commander wizards step behind a pillar between attacks if they can get back in time. |
| Replays | A run is stored as seed, kit and choices. Replaying them rebuilds it exactly. |

### Numbers changed from the doc

With the doc's numbers, the Spellsword and Skull cleared every Easy Forest run, so no gate was a gamble.

| Number | Doc | Now |
| --- | --- | --- |
| Rune Strike cost | 15 mana | 25 mana |
| Raise Skeleton cost | 25 mana | 35 mana |
| Skeleton HP and damage | 30 HP, 60% of Power | 20 HP, 40% of Power |
| Corpse Burst damage | 200% | 150% |

## Milestone 3: menus, loot and saves

| Topic | Decision |
| --- | --- |
| Item engine | All 48 items, 30 unique effects, 9 sets and 7 potions were built together, so one set of rules covers them. |
| Damage bonuses | Every bonus adds up, then multiplies once. +20% and +30% make +50%. |
| Vault | Worn gear counts toward the 12 slots. Starter gear is free and never stored. |
| Belt | The first slot falls back to the free Minor Health Potion. The second stays empty until filled. |
| Full vault | Drops wait on the Unpack screen until each is kept or scrapped. |
| Scrapping | A station's own material is returned: timber for weapons, ore for armour, crystal for rings. Potions return nothing. |
| Potion drops | They use the odds of the room they come from, and a potion's fixed rarity decides which one it is. |
| Kills by burn, poison, thorns and pushes | Count as the wizard's own. |
| Unearth | Can't raise bosses. A raised enemy keeps its own damage, and Summon Power doesn't change it. |
| Execute, Soul Tether, Thornmail | Execute triggers only on the wizard's hits. Reflected damage can't be reflected again. |
| Random seeds | The save holds one number that every run seed comes from, so reloading can't reroll a run. |
| Unfinished runs | Stored as seed, kit and choices. If an update changes how that run plays out, the run is called off and the kit is returned. |
| Unreadable saves | Set aside under a second key, never overwritten. |
| Third slot, mid-run equipping | Ring, and not allowed. Both are the doc's defaults. |

## Milestone 4: Mines and difficulties

| Topic | Decision |
| --- | --- |
| Unstable crystal | Blocks movement, not shots. It explodes when a shot crosses it, a unit is pushed into it, or an area attack reaches it. The blast hurts everyone, sets off nearby crystals, and leaves plain floor. Its 20 damage is the same at every difficulty. |
| Hazard kills | Spikes and crystals count as the wizard's own kills, as pits do. |
| Mines budgets | Every Mines enemy costs 4, so budgets of 10, 12 and 14 buy two, three and three enemies. |
| Tunneller | Can't be seen, hit or bumped into while underground. |
| Deep Golem | Slams when the wizard is within 2 tiles on its fifth attack. Pits and pillars are safe from it, but nobody stands there. |
| Kit rating | Common 3, Uncommon 5, Rare 8, Legendary 11, Exotic 14, Celestial 18, added over three items. The starter kit rates 9 against Easy Forest's 10. |
| Training yard | Averages 12 practice fights of up to 30 seconds. Mana "runs out" when no damage or summoning spell can be paid for. |
| Root Snare | Skips enemies that can already hit the wizard, because roots don't stop attacks. |

## Milestone 5: progression, base and contracts

| Topic | Decision |
| --- | --- |
| Skill tree | 60 nodes, 10 per branch in 6 tiers. Every node costs 1 point. A tier opens once the build holds any node from the tier above it. |
| Learned spells | 11 exist, 2 or 3 per combat branch. One is in use at a time, and swapping between known ones is free at the base. |
| XP bar | The doc gives no size. It starts at 40 XP, grows by 5 per point and stops at 100. A Medium iteration pays about 35. |
| New build slots | Start empty with every point free to spend. |
| Shut gates | Under a boss contract the run goes straight on, with no gate screen. |
| Loot quality | The contract's base bonus raises bump chance during the run. The 20% for each extra boss applies only to materials and dust. |
| Modifiers | Six exist. Each boss gate shows the next one, and none repeats until all have been used. |
| Craft storage | Potions in the brewery hold a shelf place, as gear holds a vault slot. |
| Refills | Each charge costs a quarter of the herbs a craft at that rarity needs. |
| Vault, Observatory and Yard prices | The doc names only the materials. Amounts are in `data/base.json`. |
| Training yard | Free to use. The building raises how many enemies it can copy, from 2 to 8. |

### Balance changes from the doc

The doc's numbers put Necromancer, Swarm and Arcane kits far ahead of the rest. These changes narrow the gap.

| Number | Doc | Now |
| --- | --- | --- |
| Iteration scaling | 1.35 HP, 1.25 damage | 1.2 HP, 1.15 damage |
| After a boss | Nothing | Restores 30% of Max HP |
| Briar Archer | Always steps back | One step back per shot, so slow wizards can catch it |
| Runeplate | 40 Armour, 0.6 s steps | 32 Armour, 0.5 s steps |
| Light armour (Cinder, Oilskin, Frostweave, Butcher's, Wolfhide, Leechsilk) | 5 to 15 Armour | 20 to 32 Armour |
| Summoner and mage armour (Gravewoven, Darkmoon) | 8 and 22 Armour | 5 and 9 Armour |
| Gravewoven Robe | Summons +40% HP, +20% damage | +20% HP, +10% damage |
| Tortoiseshell Aegis | 30 Armour, shields +50% | 22 Armour, shields +35% |
| Fight length | 28 s target, with simulated fights at 10 to 21 s | Medium and Hard enemies have 40% more HP and deal damage divided by 1.4, the fix the doc suggests. Easy is unchanged so new players aren't punished |
| Anger timer in normal rooms | 45 s | 60 s, to suit the longer fights |
| Weapon spells | See the loot table | Ignite 130%, Ice Shard 190% and 40% slow, Miasma 65%, Chain Lightning 190%, Dirge 135%, Shovel Smack 230%, Barkskin 16, Groundslam 150%, Lunar Tide 100%, Moonbeam 150% or 220% |
| Others | See the loot table | Last Rites 25%, Unearth at full HP, bees 18% of Power, Maul 14 Armour, Spade 25 Max HP, Rootstaff 10 Max HP |

## Milestone 6: feel, sound and recap

| Topic | Decision |
| --- | --- |
| Slow motion | Quarter speed for 1 second of real time when a hit leaves the wizard below 10% HP, a potion is drunk or a boss falls. Only at 1x and 2x. |
| Reduced motion | Turns off slow motion and all menu animation. |
| Sound | Made in code with Web Audio, so there is nothing to download. Starts after the first tap, as iOS requires. No music. |
| Commentary | One line at a time, 2.5 seconds apart, and each kind of moment once per fight. Lines are in `data/commentary.json`. |
| Auto-path | Off by default. Safe looks for healing, Rich looks for elites and chests. Gates always wait for the player. |
| Run length | Three Medium iterations take a median of 13.5 minutes of fighting at 1x, plus time spent choosing. |
| Art mood | Grim and weathered, inspired by Dark Souls, at the owner's request. The doc's oversized hat and bright eyes gave way to a gaunt figure with a shadowed face. |
| Wizard sprite | Two layers, so all 256 kits need only 32 drawings. Each armour is a full outfit with an empty fist, and the weapon is placed at the hand position listed in the manifest. Rings don't show. |
| Wizard movement | Steps bob, and attacks swing or raise the weapon, in code. The legs aren't drawn walking yet, because that needs about 48 more PixelLab generations. |
| Forest enemies | Same grim style as the wizard, on 64 px frames so claws and bows can reach past the tile. West is east mirrored. The Mimic and Elder Stag, and the Spore Toad's attack, move in code or reuse poses, to save PixelLab generations. |
| Elder Stag size | Its art is 96 px tall, but it still fills one tile in the rules. It turns see-through while the wizard is behind it, and sinks a little in the top row so its head stays on screen. |
| Forest scenery | The ground is drawn in code from noise, because PixelLab's versions came out patterned and didn't tile. It stays plain and low in contrast. Pillars, pits and spikes are neutral grey, because the Mines use them too. |
| Pillars | Drawn 64 px tall and in depth order with the units, so whoever stands behind one is partly covered. |
| Summons | Same grim style. The Skeleton's walk and the Grave Hound's trot are drawn, and the rest of the movement reuses poses. The Bee is drawn from above, so one picture is turned for all four directions. |
| Weapon and armour icons | Made from the finished sprites, so an icon always matches what the wizard wears. Armour shows him from head to waist. This cost no PixelLab generations. |
| Other art | Still placeholders. PixelLab spending waits for the owner's go-ahead on each batch. |

## Project

- **Tools:** TypeScript, Vite, Canvas 2D and Vitest, because the repo was empty.
- **Art:** `assets/` is copied to the site root, so the manifest's paths are relative to `assets/`. Art URLs carry a build ID so a new deploy never shows old sprites.
- **Code-drawn visuals:** health bars, the shield ring, the lightning line and text. The doc already draws rarity frames in code.
- **Deploy:** GitHub Pages serves the committed `docs/` folder from a branch. Tests run locally before a push, because the owner is out of Actions minutes. The workflow only runs by hand.
