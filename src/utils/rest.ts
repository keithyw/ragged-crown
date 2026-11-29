import type { Placement, Zone } from '@shared/types'
import { lookupPlacementDef, type DefLookup } from './content'
import { thingToMove } from './moving'
import { statusesOf } from './status'
import { REST_MINUTES } from './time'
import type { PlayerCharacter } from '@/types'

// Resting ([Time 7], tools DATA-MODEL.md section 11.1).

/**
 * Whether the party stands on a restable bed with nothing on it. Invisible
 * objects don't count as on it, the same "top visible thing" the move command
 * picks.
 */
export const isOnRestableBed = (
	stack: Placement[],
	defs: DefLookup,
): boolean => {
	const top = thingToMove(stack, defs)
	if (!top) return false
	const def = lookupPlacementDef(defs, top)
	return def?.kind === 'object' && !!def.isRestable
}

/**
 * Whether the party may rest where it stands: the zone allows it (no flag means
 * it does), or the cell has a restable bed.
 */
export const canRestAt = (
	zone: Zone,
	stack: Placement[],
	defs: DefLookup,
): boolean => zone.canRest !== false || isOnRestableBed(stack, defs)

/**
 * The first hour of a rest that brings a fight ([Time 13]): one roll an hour,
 * and a roll with nothing that can appear passes quietly. Undefined when the
 * rest is undisturbed.
 */
export const restInterruption = <T>(
	rolls: () => boolean,
	makeEncounter: () => T | undefined,
): { hour: number; encounter: T } | undefined => {
	for (let hour = 1; hour <= REST_MINUTES / 60; hour++) {
		const encounter = rolls() ? makeEncounter() : undefined
		if (encounter) return { hour, encounter }
	}
	return undefined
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
