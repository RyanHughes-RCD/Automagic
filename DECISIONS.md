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
| Enemy targets | The nearest unit by steps. Ties go to the wizard. | The doc doesn't define targeting. |
| "Adjacent" | The four tiles one step away. | Range is counted in steps. |
| Stalemate | From 45 s, enemy damage gains 10% of its base each full second, added not compounded. | Simplest reading. |

## Spells and summons

| Topic | Decision |
| --- | --- |
| Skeletons | One attack a second, 0.4 s steps, range 1, no armour. The doc gives only HP and damage. |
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
| Guardian | Its points are counted, but no kit here can win with it. Building one throws an error until its behaviour arrives with Runeplate. |

## Scope of milestone 1

- **Rarity:** each item is worn at its lowest rarity. Random bonuses are off, which keeps the weapon comparison fair.
- **Status effects:** only stun, shield and push exist, because only they are used. Burn, poison, slow, freeze and root wait for the items that need them.
- **Set bonuses:** not built. No kit here has two items sharing a tag.
- **Spells:** two per wizard. The learned spell needs the skill tree.
- **Low HP option:** the simulator and debug screen can start at 35% HP. A full-HP wizard never needs a potion in one Easy room.

## Project

- **Tools:** TypeScript, Vite, Canvas 2D and Vitest, because the repo was empty.
- **Art:** `assets/` is copied to the site root, so the manifest's paths are relative to `assets/`. Art URLs carry a build ID so a new deploy never shows old sprites.
- **Code-drawn visuals:** health bars, the shield ring, the lightning line and text. The doc already draws rarity frames in code.
- **Deploy:** every push is tested. Only `main` deploys.
