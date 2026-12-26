export interface DamageInput {
  base: number; critMultiplier: number; bonusMultiplier: number; armour: number; shield: number; hp: number;
}
export interface DamageResult { afterCrit: number; afterBonus: number; afterArmour: number; absorbed: number; hpLost: number }

/**
 * Order: critical hit, damage bonuses, armour, shield, then HP.
 * Fractions are kept. Rounding here would make low armour useless against small hits.
 */
export function resolveDamage(d: DamageInput): DamageResult {
  const afterCrit = d.base * d.critMultiplier;
  const afterBonus = afterCrit * d.bonusMultiplier;
  const afterArmour = (afterBonus * 100) / (100 + d.armour);
  const absorbed = Math.min(d.shield, afterArmour);
  const hpLost = Math.min(d.hp, afterArmour - absorbed);
  return { afterCrit, afterBonus, afterArmour, absorbed, hpLost };
}
