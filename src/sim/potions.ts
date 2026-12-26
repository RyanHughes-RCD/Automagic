import { getPotion, tuning } from './content';
import type { Fight } from './fight';
import type { PotionDef, PotionStack } from './types';

export interface BeltSlot { potion: PotionDef; charges: number }
export const createBelt = (stacks: PotionStack[]): BeltSlot[] =>
  stacks.map((s) => ({ potion: getPotion(s.potion), charges: s.charges }));

function drink(fight: Fight, slot: BeltSlot) {
  const { stats } = fight.loadout;
  const strength = 1 + fight.value('potion-strength');
  slot.charges--;
  let healed = 0;
  const dry = fight.value('no-potion-healing') > 0;
  for (const effect of slot.potion.effects) {
    if (dry && effect.type.startsWith('heal')) continue;
    switch (effect.type) {
      case 'heal': healed += fight.heal(effect.amount * strength, slot.potion.name); break;
      case 'heal-full': healed += fight.heal((fight.wizard.maxHp / (stats.healing / 100)) * strength, slot.potion.name); break;
      case 'mana': fight.gainMana(effect.amount * strength); break;
      case 'mana-full': fight.gainMana(stats.maxMana); break;
      case 'armour': fight.bonusArmour += effect.amount * strength; break;
      case 'block': fight.blockUntil = fight.now + effect.seconds * 1000 * strength; break;
    }
  }
  fight.potionDamage += fight.value('damage-per-potion');
  fight.emit({ type: 'potion', potion: slot.potion.id, healed });
}

/** Called after each hit the wizard survives. Potions never prevent death. */
export function checkHealthPotions(fight: Fight) {
  const { wizard } = fight;
  if (!wizard.alive || wizard.hp <= 0 || fight.healthPotionReadyAt > fight.now) return;
  const trigger = (s: BeltSlot) => (s.potion.trigger.type === 'hp-at-or-below' ? s.potion.trigger.share : 0);
  const ready = fight.belt.filter((s) => s.charges > 0 && trigger(s) > 0 && wizard.hp <= wizard.maxHp * trigger(s));
  if (!ready.length) return;
  fight.healthPotionReadyAt = fight.now + tuning.healthPotionCooldownSeconds * 1000;
  // If one hit sets off several, only the one with the highest trigger fires.
  drink(fight, ready.reduce((a, b) => (trigger(b) > trigger(a) ? b : a)));
}

/** Called when the wizard is about to act. */
export function checkManaPotions(fight: Fight) {
  if (fight.anySpellAffordable()) return;
  const slot = fight.belt.find((s) => s.charges > 0 && s.potion.trigger.type === 'no-spell-affordable');
  if (slot) drink(fight, slot);
}

export function drinkAtStart(fight: Fight) {
  if (!fight.tough) return;
  for (const slot of fight.belt) if (slot.charges > 0 && slot.potion.trigger.type === 'tough-room-starts') drink(fight, slot);
}
