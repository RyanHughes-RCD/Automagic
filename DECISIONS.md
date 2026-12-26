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

## Project

- **Tools:** TypeScript, Vite, Canvas 2D and Vitest, because the repo was empty.
- **Art:** `assets/` is copied to the site root, so the manifest's paths are relative to `assets/`. Art URLs carry a build ID so a new deploy never shows old sprites.
- **Code-drawn visuals:** health bars, the shield ring, the lightning line and text. The doc already draws rarity frames in code.
- **Deploy:** every push is tested. Only `main` deploys.
