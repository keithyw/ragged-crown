import type { Attributes } from '@/types'

export const SAVED_GAMES_KEY = 'crpg_saved_games_v2'
export const STORAGE_KEY = 'crpg_created_characters_v1'

export const STARTING_POOL = 10
export const DEFAULT_STAT = 10
export const DEFAULT_HP = 6
export const DEFAULT_SP = 0
/**
 * The XP a starting character begins with: a penalty they earn back to reach 0
 * ([Combat 22]). Characters created after the tutorial zones start at 0.
 */
export const STARTING_XP = -500
/** The party's class points until a quest sets `classPoints` ([Classes 10]). */
export const STARTING_CLASS_POINTS = 2
/** The one-time offer with a first class ([Trainers 5]): keep and add, or reset. */
export const KEEP_BONUS_POINTS = 24
export const RESET_STAT = 12
export const RESET_POINTS = 20
/** An attribute this high adds a skill point a level to its category ([Classes 19]). */
export const SKILL_BONUS_STAT = 15
/** A race's creation limits where it sets none (tools DATA-MODEL.md 15). */
export const RACE_MIN_STAT = 3
export const RACE_MAX_STAT = 18
/** A new character's age is rolled between these, inclusive ([Time 10]). */
export const STARTING_AGE_MIN = 15
export const STARTING_AGE_MAX = 18
/** What initiative starts from, for characters and monsters ([Combat 17]). */
export const BASE_INITIATIVE = 6
export const MIN_STAT = 1
export const MAX_STAT = 18

export const DEFAULT_ATTRIBUTES: Attributes = {
	strength: DEFAULT_STAT,
	dexterity: DEFAULT_STAT,
	intelligence: DEFAULT_STAT,
	wisdom: DEFAULT_STAT,
	personality: DEFAULT_STAT,
	speed: DEFAULT_STAT,
	constitution: DEFAULT_STAT,
}

export const STR_DESC =
	'Determines physical damage bonus and carrying capacity.'
export const DEX_DESC = 'Influences accuracy, ranged attacks, and evasion rate.'
export const INT_DESC =
	'Determines maximum spell points and magic power for arcane spells.'
export const WIS_DESC = 'Enhances divine magic efficacy and magic resistance.'
export const PER_DESC =
	'Affects merchant pricing, NPC interactions, and party leadership.'
export const SPD_DESC =
	'Determines turn order priority in combat and movement rate.'
export const CON_DESC = "Adds to a character's maximum health points."
