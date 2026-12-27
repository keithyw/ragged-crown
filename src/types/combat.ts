// src/types/combat.ts
import type { Qualifiers } from '@shared/types'
import type { CharacterCurrency } from './player'

export type CombatPhase =
	| 'INIT'
	| 'PLANNING'
	| 'CONFIRMATION'
	| 'EXECUTING'
	| 'POST_COMBAT'
	| 'GAME_OVER'
export type PlanningSubPhase =
	'ACTION_SELECT' | 'TARGET_SELECT' | 'SPELL_SELECT'

export type CombatActionType =
	'ATTACK' | 'THROW' | 'DEFEND' | 'CAST_SPELL' | 'ADVANCE'

export interface SelectedTarget {
	type: 'MONSTER_GROUP' | 'PARTY_MEMBER'
	index: number
}

export interface QueuedAction {
	actorId: string
	actionType: CombatActionType
	target?: SelectedTarget
	spellId?: string
	/** The level the spell is cast at ([Spells 5]). */
	spellLevel?: number
	/** A dual wielder's attack names its hand ([Combat 27]); absent otherwise. */
	weaponSlot?: 'hand1' | 'hand2'
}

/** A spell being chosen: the spell, then the level, then who it is for. */
export interface PendingCast {
	spellId?: string
	level?: number
}

/** One weapon thrown in a fight, given back if it is won ([Combat 39]). */
export interface ThrownWeapon {
	actorId: string
	/** The entry it was thrown from. */
	uid: string
	itemId: string
	qualifiers?: Qualifiers
	/** It came from a pile (a def with a `maxQuantity`). */
	piles: boolean
	slot: 'hand1' | 'hand2'
}

/**
 * What the party earned from a won encounter, for the post-combat popup
 * ([Game 28]). Loot joins it when it exists.
 */
export interface CombatGains {
	/** What each surviving character received ([Combat 15]). */
	xpEach: number
	/** The characters who received it. */
	recipients: string[]
	/** Each living member's share times the members ([Currency 12]). */
	currency?: CharacterCurrency
}
