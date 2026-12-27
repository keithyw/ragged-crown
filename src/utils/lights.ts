import type { ItemDef } from '@shared/types'
import type { PartyLight, PlayerCharacter } from '@/types'
import { slotOf } from './equipment'
import { removeFromInventory } from './inventory'
import { hasStatus } from './status'
import { NO_LIGHT_RADIUS } from '@/constants/map'

// Carried lights ([Game 36], tools DATA-MODEL.md 13.4).

type Items = Map<string, ItemDef>

/**
 * How far the party's own light reaches in a dark zone: the strongest lit light
 * held in a hand by someone able to hold it up, or a spell's light on the party,
 * otherwise the 3x3 around them. Lights don't add up.
 */
export const partyLightRadius = (
	party: PlayerCharacter[],
	items: Items,
	spellLight?: PartyLight | null,
): number =>
	Math.max(
		NO_LIGHT_RADIUS,
		spellLight?.radius ?? 0,
		...party
			.filter((c) => !hasStatus(c, 'dead') && !hasStatus(c, 'unconscious'))
			.flatMap((c) =>
				(c.inventory ?? []).map((e) => {
					const slot = slotOf(c, e.uid)
					const isHeld = slot === 'hand1' || slot === 'hand2'
					return isHeld && e.light?.minutes
						? (items.get(e.itemId)?.light?.radius ?? 0)
						: 0
				}),
			),
	)

/**
 * The minutes of light the party has left ([Spells 10]): the longest of the
 * lights that are shining (held as above, or a spell's). 0 with none.
 */
export const partyLightMinutes = (
	party: PlayerCharacter[],
	items: Items,
	spellLight?: PartyLight | null,
): number =>
	Math.max(
		0,
		spellLight?.minutes ?? 0,
		...party
			.filter((c) => !hasStatus(c, 'dead') && !hasStatus(c, 'unconscious'))
			.flatMap((c) =>
				(c.inventory ?? []).map((e) => {
					const slot = slotOf(c, e.uid)
					const isHeld = slot === 'hand1' || slot === 'hand2'
					return isHeld && items.get(e.itemId)?.light
						? (e.light?.minutes ?? 0)
						: 0
				}),
			),
	)

/**
 * Burns every lit light in the party's packs, held or not, for the minutes that
 * passed. One that runs out is left empty if it can be refilled, and is gone if
 * it can't. `messages` says which ran out.
 */
export const burnLights = (
	party: PlayerCharacter[],
	minutes: number,
	items: Items,
): { party: PlayerCharacter[]; messages: string[] } => {
	const messages: string[] = []
	const burnt = party.map((member) => {
		let next = member
		for (const entry of member.inventory ?? []) {
			if (!entry.light?.minutes) continue
			const left = Math.max(0, entry.light.minutes - minutes)
			const def = items.get(entry.itemId)
			if (left === 0 && def && !def.light?.isRefillable) {
				next = removeFromInventory(next, entry.uid)
				messages.push(`${member.name}'s ${def.name} burns out.`)
				continue
			}
			if (left === 0 && def) {
				messages.push(`${member.name}'s ${def.name} runs dry.`)
			}
			next = {
				...next,
				inventory: next.inventory?.map((e) =>
					e.uid === entry.uid ? { ...e, light: { minutes: left } } : e,
				),
			}
		}
		return next
	})
	return { party: burnt, messages }
}
