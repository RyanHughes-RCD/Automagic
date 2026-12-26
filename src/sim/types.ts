export interface Vec { x: number; y: number }
export type Rarity = 'common' | 'uncommon' | 'rare' | 'legendary' | 'exotic' | 'celestial';
export type StyleId = 'aggressive' | 'cautious' | 'commander' | 'guardian';
export type StatId =
  | 'maxHp' | 'maxMana' | 'manaRecovery' | 'power' | 'armour'
  | 'haste' | 'critChance' | 'healing' | 'summonPower';
export type Stats = Record<StatId, number>;

export interface ItemDef {
  id: string; name: string; slot: 'weapon' | 'armour' | 'ring'; from: Rarity;
  style: StyleId | null; tags: string[]; stats: Partial<Stats>; icon: string;
  /** Weapons only. */
  range?: number; spells?: string[]; projectile?: string | null;
}

export type SpellRole = 'damage' | 'control' | 'summon';
export type SpellCondition =
  | { type: 'adjacent-enemies'; min: number }
  | { type: 'own-shield'; min: number }
  | { type: 'summons-below'; summon: string; count: number }
  | { type: 'summon-beside-enemies'; summon: string; min: number };
export type SpellEffect =
  | { type: 'damage'; to: 'target'; power: number }
  | { type: 'damage'; to: 'adjacent'; power: number; spendShield?: boolean }
  | { type: 'damage'; to: 'chain'; power: number; jumps: number; jumpRange: number }
  | { type: 'shield'; amount: number }
  | { type: 'push'; to: 'target'; tiles: number }
  | { type: 'stun'; to: 'adjacent'; seconds: number }
  | { type: 'summon'; summon: string }
  | { type: 'detonate'; summon: string; minEnemies: number; power: number };
export interface SpellDef {
  id: string; name: string; mana: number; role: SpellRole;
  target: 'enemy-in-range' | 'adjacent-enemy' | 'none';
  when: SpellCondition | null; effects: SpellEffect[]; text: string; icon: string; vfx: string;
}

export interface EnemyDef {
  id: string; name: string; map: string; hp: number; damage: number;
  attackSeconds: number; stepSeconds: number; range: number; armour: number; cost: number; art: string;
  behaviour: EnemyBehaviour;
}
export interface EnemyBehaviour {
  targeting: 'nearest' | 'wizard';
  /** Backs away when an opponent is adjacent. */
  stepsBack?: boolean;
  projectile?: string;
  /** Hits poison the target's tile. */
  poisonTile?: { damagePerSecond: number; seconds: number };
  /** Tiles it may leap to make its first attack. */
  lunge?: number;
  boss?: boolean;
  /** Every Nth attack is a charge down a line. */
  charge?: { every: number; power: number; windupSeconds: number; pillarStunSeconds: number };
  callsAtHalf?: { enemy: string; count: number };
}
export type RoomKind = 'combat' | 'elite' | 'mimic' | 'boss';
export interface BoonDef { id: string; name: string; text: string; damage: number; maxHpShare: number; stats: Partial<Stats> }
export interface SummonDef {
  id: string; name: string; hp: number; powerShare: number;
  attackSeconds: number; stepSeconds: number; range: number; armour: number; art: string;
}
export interface PotionDef {
  id: string; name: string; rarity: Rarity;
  trigger: { type: 'hp-at-or-below'; share: number };
  heal: number; charges: number; icon: string;
}
export interface StyleBehaviour {
  movement: 'close' | 'kite' | 'behind-summons';
  targeting: 'weakest' | 'nearest';
  priority: SpellRole[];
  /** Share of Max Mana that damage spells must leave for control spells. */
  manaReserve: number;
  retreatWithin: number;
  usesCover: boolean;
}
export interface StyleDef { name: string; description: string; behaviour: StyleBehaviour | null }
export interface FormationDef { id: string; enemies: [string, number, number][] }
export interface LayoutDef {
  id: string; kind: 'room' | 'boss'; maps: string[]; weight: number;
  wizard: [number, number]; tiles: string[]; formations: FormationDef[];
}

export interface Unit {
  id: number; kind: 'wizard' | 'summon' | 'enemy'; defId: string; name: string; art: string;
  /** Logical tile. A moving unit owns its destination as soon as the step starts. */
  pos: Vec;
  /** For drawing only: where the current step began, and when (ms). */
  from: Vec; stepStart: number; stepEnd: number; facing: Vec;
  hp: number; maxHp: number; shield: number; armour: number; damage: number; range: number;
  attackMs: number; stepMs: number;
  /** Times (ms) at which the unit may next attack or step. */
  nextAttack: number; nextStep: number;
  stunnedUntil: number; stunImmuneUntil: number;
  alive: boolean;
  elite: boolean; boss: boolean; behaviour: EnemyBehaviour | null;
  attacksMade: number;
  poison: { damagePerSecond: number; until: number; nextPulse: number } | null;
  /** A heavy attack being wound up. Stuns cancel it. */
  windup: { tiles: Vec[]; dir: Vec; at: number } | null;
  calledHelp: boolean;
  /** Last spike cycle that hurt this unit. */
  spikedIn: number;
}

export type FightEvent = { t: number } & (
  | { type: 'step'; unit: number; to: Vec }
  | { type: 'attack'; unit: number; target: number }
  | { type: 'cast'; spell: string; targets: number[]; at: Vec }
  | { type: 'hit'; source: number | null; target: number; by: string; hpLost: number; absorbed: number; crit: boolean }
  | { type: 'shield'; unit: number; amount: number }
  | { type: 'push'; unit: number; from: Vec; to: Vec; collided: boolean }
  | { type: 'stun'; unit: number; until: number }
  | { type: 'summon'; unit: number; at: Vec }
  | { type: 'death'; unit: number; by: string }
  | { type: 'windup'; unit: number; tiles: Vec[]; until: number }
  | { type: 'charge'; unit: number; tiles: Vec[]; stunned: boolean }
  | { type: 'pit'; unit: number; at: Vec }
  | { type: 'potion'; potion: string; healed: number }
  | { type: 'end'; won: boolean }
);
/** Omit that keeps each member of the union separate. */
export type NewEvent = FightEvent extends infer E ? (E extends FightEvent ? Omit<E, 't'> : never) : never;
