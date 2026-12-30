import type {
	Currency,
	NpcClass,
	NpcSkill,
	Qualifiers,
	SkillPointPool,
} from '@shared/types'

/**
 * A condition on a character or monster ([Combat 21]). Several can be held at
 * once. An interrupted rest puts characters to sleep and an attack can leave
 * one unconscious ([Status 3]); monsters only ever die.
 */
export type Status = 'dead' | 'asleep' | 'unconscious'

export type GenderType = 'male' | 'female' | 'non-binary'
export interface ResourceBar {
	current: number
	max: number
}

export interface Attributes {
	strength: number
	dexterity: number
	intelligence: number
	wisdom: number
	personality: number
	speed: number
	constitution: number
}
export interface NpcProfile {
	isPermanent?: boolean // True for core story characters (cannot be dismissed/deleted)
	isLocked?: boolean // User toggle to prevent accidental dismissal/deletion of hired NPCs
}

/**
 * One cell of a character's inventory: an instance of an item, weapon or armor
 * def (tools DATA-MODEL.md section 7). `quantity` only when the def has a
 * `maxQuantity`. Game-only for now; whether it is shared is open ([Inventory 19]).
 */
export interface InventoryEntry {
	uid: string
	itemId: string // the def's _id
	quantity?: number
	/** Weapons and armor only: rolled once on pickup, then carried ([Game 24]). */
	qualifiers?: Qualifiers
	/**
	 * A carried light once lit ([Game 33]): the minutes it has left, 0 when it
	 * is empty. Absent = never lit.
	 */
	light?: { minutes: number }
	/** Uses taken from the one in use, when its def allows more than one. */
	usesSpent?: number
}

/**
 * The coins one character holds, a count per currency (tools DATA-MODEL.md
 * section 8). A field left out is 0. They never sit in the inventory and weigh
 * nothing. Game-only.
 */
export type CharacterCurrency = Partial<Record<Currency, number>>

/**
 * Where a piece can be equipped (tools DATA-MODEL.md section 7, [Inventory 37]).
 * One slot per armor `type`, except 10 rings (fingers) and 2 earrings. `hand1`
 * and `hand2` hold weapons; a shield has its own slot, and so does ammo. No primary hand.
 */
export type EquipmentSlot =
	| 'head'
	| 'chest'
	| 'legs'
	| 'hands'
	| 'wrists'
	| 'feet'
	| 'shoulders'
	| 'belt'
	| 'cloak'
	| 'shield'
	| 'neck'
	| 'brooch'
	| `ring${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10}`
	| `earring${1 | 2}`
	| 'hand1'
	| 'hand2'
	| 'ammo'

/**
 * What a character has equipped: slot to the `uid` of an inventory entry. A
 * piece never leaves the inventory; this map is only the mark.
 */
export type Equipment = Partial<Record<EquipmentSlot, string>>

/** A pile of food someone in the party carries, for the rest prompt ([Time 12]). */
export interface FoodChoice {
	memberId: string
	memberName: string
	uid: string // the inventory entry
	itemName: string
	quantity: number
}

/** An item waiting to be handed out by a GIVE_ITEM interaction ([Game 17]). */
export interface PoolItem {
	itemId: string
	quantity: number
	qualifiers?: Qualifiers
}

/** The pool being distributed, and the cell leftovers go back to. */
export interface GivePool {
	pos: { x: number; y: number }
	items: PoolItem[]
}

export interface PlayerCharacter {
	id: string
	name: string
	gender: GenderType
	/**
	 * A race's `_id`. Holds its business `id` (HUMAN) when the race couldn't be
	 * looked up; `raceName` reads either.
	 */
	raceId: string
	/** Each with its own level and XP ([NPCs 6]). None = level 0. */
	classes?: NpcClass[]
	skills?: NpcSkill[]
	/** Skill points used up, by pool ([Classes 19]). What is left is worked out. */
	spentSkillPoints?: Partial<Record<SkillPointPool, number>>
	/** A recruit's class levels on joining, which earn no skill points. */
	joinLevels?: Record<string, number>
	deityId?: string // a deity's _id
	spellIds?: string[] // known prayers: spells' _ids
	/** Experience; negative for a starting character ([Combat 22]). */
	xp: number
	/** Made in character creation, before the tutorial zones. Absent = false. */
	isStartingCharacter?: boolean
	/** In years, rolled at creation ([Time 10]). Absent on characters made before it. */
	age?: number
	hp: ResourceBar
	sp: ResourceBar
	attributes: Attributes
	order: number
	statuses: Status[]
	portrait?: string
	npcDetails?: NpcProfile
	inventory?: InventoryEntry[]
	equipment?: Equipment
	currency?: CharacterCurrency
}
