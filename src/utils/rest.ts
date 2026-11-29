import type { Placement, Zone } from '@shared/types'
import { lookupPlacementDef, type DefLookup } from './content'
import { thingToMove } from './moving'
import { statusesOf } from './status'
import type { PlayerCharacter } from '@/types'

// Resting ([Time 7], tools DATA-MODEL.md section 11.1).

/**
 * Whether the party may rest where it stands: the zone allows it (no flag means
 * it does), or the cell has a restable bed with nothing on it. Invisible objects
 * don't count as on it, the same "top visible thing" the move command picks.
 */
export const canRestAt = (
	zone: Zone,
	stack: Placement[],
	defs: DefLookup,
): boolean => {
	if (zone.canRest !== false) return true
	const top = thingToMove(stack, defs)
	if (!top) return false
	const def = lookupPlacementDef(defs, top)
	return def?.kind === 'object' && !!def.isRestable
}

/**
 * The party after a rest: every living character back to full hit points, for
 * now (this will come to scale). The dead get nothing until they are raised.
 * Spell points will recover too, but not yet.
 */
export const restedParty = (party: PlayerCharacter[]): PlayerCharacter[] =>
	party.map((c) =>
		statusesOf(c).includes('dead')
			? c
			: { ...c, hp: { ...c.hp, current: c.hp.max } },
	)
