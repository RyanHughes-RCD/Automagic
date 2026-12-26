export interface Vec { x: number; y: number }
export type Rarity = 'common' | 'uncommon' | 'rare' | 'legendary' | 'exotic' | 'celestial';
export type StyleId = 'aggressive' | 'cautious' | 'commander' | 'guardian';
export type StatId =
  | 'maxHp' | 'maxMana' | 'manaRecovery' | 'power' | 'armour'
  | 'haste' | 'critChance' | 'healing' | 'summonPower';
export type Stats = Record<StatId, number>;

/** One rule-changing effect. `type` is matched in the simulation, and the numbers come from data. */
export interface Perk {
  type: string; value: number;
  every?: number; max?: number; seconds?: number; above?: number; below?: number; min?: number; chance?: number; penalty?: number; stat?: StatId;
  /** `stat-per`: gain `value` of `stat` for every `every` points of `from` above `over`. */
  from?: StatId; over?: number;
}
export type Slot = 'weapon' | 'armour' | 'ring';
export interface ItemDef {
  id: string; name: string; slot: Slot; from: Rarity;
  style: StyleId | null; tags: string[]; stats: Partial<Stats>; perks: Perk[]; perkText: string; icon: string;
  /** Free gear. It never drops and can't be scrapped. */
  starter?: boolean;
  /** Weapons only. */
  range?: number; spells?: string[]; projectile?: string | null;
}
export interface EffectDef { id: string; slot: Slot; name: string; text: string; perks: Perk[] }
export interface SetDef { name: string; two: { text: string; perks: Perk[] }; three: { text: string; perks: Perk[] } }
/** One owned item. Everything else about it comes from its definition. */
export interface Gear {
  uid: number; item: string; rarity: Rarity;
  bonuses: { stat: StatId; value: number }[]; effects: string[]; locked?: boolean;
}
export type Material = 'timber' | 'ore' | 'crystal' | 'herbs';
export interface MapDef {
  id: string; name: string; text: string; favours: string; punishes: string; materials: [Material, Material];
  threat: Record<'easy' | 'medium' | 'hard', number>; floor: string;
}
/** A twist that lasts from one iteration to the end of the run. */
export interface ModifierDef { id: string; name: string; text: string; perks: { type: string; value: number }[] }
export interface PotionStack { uid: number; potion: string; charges: number }
export interface Kit {
  weapon: Gear; armour: Gear; ring: Gear; potions: PotionStack[];
  /** Skill node IDs, and the one learned spell in use. */
  skills?: string[]; learned?: string | null;
}
export interface BranchDef { id: string; name: string; text: string }
export interface SkillNode {
  id: string; branch: string; tier: number; name: string; kind: 'small' | 'large' | 'spell' | 'keystone'; text: string; perks: Perk[]; spell?: string;
}

export type SpellRole = 'damage' | 'control' | 'summon' | 'shield';
export type SpellCondition =
  | { type: 'adjacent-enemies'; min: number }
  | { type: 'own-shield'; min: number }
  | { type: 'no-shield' }
  | { type: 'own-hp-below' | 'own-hp-above'; share: number }
  | { type: 'summons-below'; summon: string; count: number }
  | { type: 'summons-at-least'; summon: string; count: number }
  | { type: 'summon-beside-enemies'; summon: string; min: number }
  | { type: 'enemies-within'; radius: number; min: number }
  | { type: 'enemies-alive' | 'enemies-poisoned'; min: number }
  | { type: 'can-unearth' }
  | { type: 'can-devour'; share: number }
  // These pick out which enemies may be targeted.
  | { type: 'target-burn'; min: number }
  | { type: 'target-hp-below'; share: number }
  | { type: 'target-not-rooted' | 'target-not-poisoned' };
/** Who an effect reaches. `area` is 3x3 around the target. */
export type Reach = 'target' | 'adjacent' | 'chain' | 'within' | 'all' | 'line' | 'area';
export type SpellEffect =
  | { type: 'damage'; to: Reach; power: number; powerAboveHalfMana?: number; healShare?: number; spendShield?: boolean; jumps?: number; jumpRange?: number; radius?: number; tiles?: number }
  | { type: 'shield'; amount: number }
  | { type: 'push'; to: Reach; tiles: number }
  | { type: 'stun' | 'freeze' | 'root'; to: Reach; seconds: number; radius?: number }
  | { type: 'burn'; to: Reach; stacks: number }
  | { type: 'slow'; to: Reach; percent: number }
  | { type: 'combust'; to: 'target' }
  | { type: 'cloud'; power: number; seconds: number }
  | { type: 'contagion' }
  | { type: 'summon'; summon: string; count?: number; seconds?: number }
  | { type: 'summon-frenzy'; summon: string; seconds: number }
  | { type: 'unearth'; hpShare: number }
  | { type: 'stoneform'; seconds: number }
  | { type: 'devour'; share: number; heal: number }
  | { type: 'detonate'; summon: string; minEnemies: number; power: number };
export interface SpellDef {
  id: string; name: string; mana: number; hp?: number; role: SpellRole;
  /** Learned spells only. A weapon's spells follow the weapon. */
  style?: StyleId;
  target: 'enemy-in-range' | 'adjacent-enemy' | 'none';
  when: SpellCondition | null; effects: SpellEffect[]; text: string; icon: string; vfx: string;
}

export interface EnemyDef {
  id: string; name: string; map: string; hp: number; damage: number;
  attackSeconds: number; stepSeconds: number; range: number; armour: number; cost: number; art: string;
  behaviour: EnemyBehaviour;
  /** For the bestiary. */
  text: string;
  size?: number;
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
  /** Seconds spent underground before it surfaces beside the wizard. */
  burrows?: number;
  /** Never moves or attacks. */
  still?: boolean;
  /** Every Nth action shields an ally instead. */
  shieldsAlly?: { every: number; amount: number };
  /** Every Nth attack slams every tile within `radius`. */
  slam?: { every: number; power: number; windupSeconds: number; radius: number };
  armourFallsWithHp?: boolean;
  callsAtHalf?: { enemy: string; count: number };
}
export type RoomKind = 'combat' | 'elite' | 'mimic' | 'boss';
export interface BoonDef { id: string; name: string; text: string; damage: number; maxHpShare: number; stats: Partial<Stats> }
export interface SummonDef {
  id: string; name: string; hp: number; powerShare: number;
  attackSeconds: number; stepSeconds: number; range: number; armour: number; art: string;
}
export type PotionTrigger = { type: 'hp-at-or-below'; share: number } | { type: 'no-spell-affordable' } | { type: 'tough-room-starts' };
export type PotionEffect =
  | { type: 'heal' | 'mana' | 'armour'; amount: number } | { type: 'heal-full' | 'mana-full' } | { type: 'block'; seconds: number };
export interface PotionDef {
  id: string; name: string; rarity: Rarity; trigger: PotionTrigger; effects: PotionEffect[]; charges: number; text: string; icon: string;
}
export interface StyleBehaviour {
  movement: 'close' | 'kite' | 'behind-summons' | 'hold';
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
  poison: { damagePerSecond: number; until: number; nextPulse: number; mine: boolean; /** Contagion can double one poison twice. */ doublings: number } | null;
  burn: { stacks: number; until: number; nextPulse: number } | null;
  slow: { percent: number; until: number } | null;
  frozenUntil: number; rootedUntil: number;
  /** Hits taken while slowed. */
  slowedHits: number;
  /** Timed summons vanish at this time. */
  expires: number | null;
  /** Side length in tiles. `pos` is the top left one. */
  size: number;
  /** What a raised enemy used to be. */
  raisedFrom: string | null;
  /** A heavy attack being wound up. Stuns cancel it. */
  /** `attacksMade` at its last retreat. */
  retreatedAt: number;
  /** Tunnellers start underground. */
  buried: boolean;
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
  | { type: 'heal'; unit: number; amount: number; by: string }
  | { type: 'status'; unit: number; status: 'burn' | 'slow' | 'freeze' | 'root' | 'poison' }
  | { type: 'proc'; unit: number; text: string }
  | { type: 'blast'; at: Vec }
  | { type: 'surface'; unit: number }
  | { type: 'end'; won: boolean }
);
/** Omit that keeps each member of the union separate. */
export type NewEvent = FightEvent extends infer E ? (E extends FightEvent ? Omit<E, 't'> : never) : never;
