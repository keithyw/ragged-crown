// src/types/combat.ts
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

export type CombatActionType = 'ATTACK' | 'DEFEND' | 'CAST_SPELL' | 'ADVANCE'

export interface SelectedTarget {
	type: 'MONSTER_GROUP' | 'PARTY_MEMBER'
	index: number
}

export interface QueuedAction {
	actorId: string
	actionType: CombatActionType
	target?: SelectedTarget
	spellId?: string
	/** A dual wielder's attack names its hand ([Combat 27]); absent otherwise. */
	weaponSlot?: 'hand1' | 'hand2'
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
