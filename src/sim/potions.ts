import { tuning } from './content';
import type { Fight } from './fight';
import type { PotionDef } from './types';

export interface BeltSlot { potion: PotionDef; charges: number }
export const createBelt = (potions: PotionDef[]): BeltSlot[] =>
  potions.map((potion) => ({ potion, charges: potion.charges }));

/** Called after each hit the wizard survives. Potions never prevent death. */
export function checkPotions(fight: Fight) {
  const { wizard } = fight;
  if (!wizard.alive || wizard.hp <= 0 || fight.healthPotionReadyAt > fight.now) return;
  const ready = fight.belt.filter((s) => s.charges > 0 && wizard.hp <= wizard.maxHp * s.potion.trigger.share);
  if (!ready.length) return;
  // If one hit sets off several, only the one with the highest trigger fires.
  const slot = ready.reduce((a, b) => (b.potion.trigger.share > a.potion.trigger.share ? b : a));
  slot.charges--;
  fight.healthPotionReadyAt = fight.now + tuning.healthPotionCooldownSeconds * 1000;
  const healed = fight.heal(wizard, slot.potion.heal);
  fight.emit({ type: 'potion', potion: slot.potion.id, healed });
}
