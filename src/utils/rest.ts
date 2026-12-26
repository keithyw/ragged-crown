import type { ItemDef, Placement, Zone } from '@shared/types'
import { lookupPlacementDef, type DefLookup } from './content'
import { removeFromInventory } from './inventory'
import { thingToMove } from './moving'
import { hasStatus, withoutStatus } from './status'
import { REST_MINUTES } from './time'
import type { FoodChoice, PlayerCharacter } from '@/types'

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
 * now (this will come to scale), and full spell points ([Spells 4]). An
 * unconscious one comes round with 1 hit point and a sleeper wakes
 * ([Status 3]). The dead get nothing until they are raised.
 */
export const restedParty = (party: PlayerCharacter[]): PlayerCharacter[] =>
	party.map((c) => {
		if (hasStatus(c, 'dead')) return c
		const current = hasStatus(c, 'unconscious') ? 1 : c.hp.max
		const statuses = withoutStatus(
			withoutStatus(c.statuses ?? [], 'unconscious'),
			'asleep',
		)
		return {
			...c,
			hp: { ...c.hp, current },
			sp: { ...c.sp, current: c.sp.max },
			statuses,
		}
	})

/**
 * Every pile of food the party carries ([Time 12]), in party order and then
 * inventory order. A dead member's pack counts: it is still with the party.
 */
export const partyFood = (
	party: PlayerCharacter[],
	items: Map<string, Pick<ItemDef, 'name' | 'isFood'>>,
): FoodChoice[] =>
	[...party]
		.sort((a, b) => a.order - b.order)
		.flatMap((c) =>
			(c.inventory ?? []).flatMap((e) => {
				const def = items.get(e.itemId)
				if (!def?.isFood) return []
				return [
					{
						memberId: c.id,
						memberName: c.name,
						uid: e.uid,
						itemName: def.name,
						quantity: e.quantity ?? 1,
					},
				]
			}),
		)

/** The character with one fewer from a pile; the last one takes the pile with it. */
export const eatOne = (
	character: PlayerCharacter,
	uid: string,
): PlayerCharacter => {
	const entry = character.inventory?.find((e) => e.uid === uid)
	if (!entry) return character
	const quantity = entry.quantity ?? 1
	if (quantity <= 1) return removeFromInventory(character, uid)
	return {
		...character,
		inventory: character.inventory?.map((e) =>
			e.uid === uid ? { ...e, quantity: quantity - 1 } : e,
		),
	}
}
