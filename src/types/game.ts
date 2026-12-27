import type { Placement, Qualifiers } from '@shared/types'

export interface GameTime {
	year: number
	month: number
	day: number
}

export type CharacterSheetContext = 'GUILD' | 'INN' | 'WORLD' | 'COMBAT'

export type Direction = 'NORTH' | 'SOUTH' | 'EAST' | 'WEST'

export type GameScreen =
	| 'INTRO'
	| 'MAIN_MENU'
	| 'LOAD_GAME'
	| 'CHARACTER_CREATION'
	| 'CHARACTER_SHEET'
	| 'PARTY_ROSTER'
	| 'INN_PARTY'
	| 'SETTINGS'
	| 'WORLD_MAP'
	| 'COMBAT'
	| 'COMBAT_PLANNING'
	| 'CUT_SCENE'

/** The "get" command's prompts ([Game ?]): a direction (or Space for the player's own cell), then which character takes the item. `all` is get all ([Inventory 50]). */
export type GetPrompt = { all?: boolean } & (
	{ step: 'direction' } | { step: 'character'; pos: { x: number; y: number } }
)

/** The "move" command's prompts ([Game 31]): which thing (a direction, or Space for the player's own cell), then which way to push it. */
export type MovePrompt =
	{ step: 'direction' } | { step: 'push'; pos: { x: number; y: number } }

/** The "rest" command's prompt away from a bed ([Time 12]): which food to eat. */
export type RestPrompt = { step: 'food' }

/** The "talk" command's prompt ([Game 25]): a direction, or Space for the player's own cell. No character is chosen. */
export type TalkPrompt = { step: 'direction' }

/** One line of a merchant's stock: an item, how many are left, and its qualifiers. */
export interface StockLine {
	uid: string
	itemId: string
	quantity: number
	qualifiers?: Qualifiers
}

/**
 * What a placed merchant is holding right now (tools DATA-MODEL.md 24.2).
 * Rolled on the first trade and again each new day, as a fresh restock.
 * Runtime only, keyed by the placement's `uid`.
 */
export interface MerchantRuntime {
	/** The day the stock was rolled, to restock on the next. */
	day: number
	stock: StockLine[]
	/** What it holds, in bronze (gold is the standard); absent cap = no limit. */
	currency: number
}

/** The open trade: which merchant placement the party is talking to ([Merchants 6]). */
export interface TradeSession {
	uid: string
}

/** The save command's prompts ([Game 41]): a title, then, if it is taken, whether to overwrite. */
export type SavePrompt = (
	{ step: 'title' } | { step: 'confirm'; title: string }
) & {
	/** Leave for the main menu once saved ([Game 45]). */
	thenQuit?: boolean
}

/** The look command's one prompt: a direction ([Game 37]). */
export type LookPrompt = { step: 'direction' }

/** The search command's prompts ([Game 38]): a direction, then who searches. */
export type SearchPrompt =
	{ step: 'direction' } | { step: 'character'; pos: { x: number; y: number } }

/** A light a spell left on the party ([Spells 8]), with the minutes left. */
export interface PartyLight {
	radius: number
	minutes: number
}

/**
 * A spell's buff on the whole party ([Spells 9]), with the minutes left.
 * The numbers are rolled when it is cast.
 */
export interface PartyBuff {
	spellId: string
	name: string
	damage: number
	toHit: number
	minutes: number
}

/**
 * The cast command's prompts on the map ([Spells 6]): who casts, which spell,
 * at what level, then on whom.
 */
export type CastPrompt =
	| { step: 'caster' }
	| { step: 'spell'; casterId: string }
	| { step: 'level'; casterId: string; spellId: string }
	| { step: 'target'; casterId: string; spellId: string; level: number }

/**
 * A placement in a zone's runtime copy. `isAltLook`: SWITCH_LOOK has switched it
 * to its def's second look ([Game 32]); never in zone data.
 */
export type RuntimePlacement = Placement & { isAltLook?: true }

/**
 * The prompts of using an object on the map ([Game 32]): a direction, who uses
 * it, then, when the object checks for an item, which one from their pack.
 */
export type ObjectUsePrompt =
	| { step: 'direction' }
	| { step: 'character'; pos: { x: number; y: number } }
	| { step: 'item'; pos: { x: number; y: number }; characterId: string }

/** The "open" command's prompts ([Game 18]): first a direction, then, when the target needs one, a character. */
export type OpenPrompt =
	{ step: 'direction' } | { step: 'character'; pos: { x: number; y: number } }
