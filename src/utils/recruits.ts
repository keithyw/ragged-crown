import type { FlagValue, ItemDef, Npc, Recruit } from '@shared/types'
import type { Equipment, PlayerCharacter } from '@/types'

// Recruiting an authored NPC at an inn ([NPCs 4], tools DATA-MODEL.md 24.3).

/** Stable, so an NPC already with the party or at an inn isn't offered again. */
export const recruitId = (npcId: string): string => `npc_${npcId}`

/** An NPC who joined, rather than a character the player created. */
export const isRecruit = (character: PlayerCharacter): boolean =>
	character.id.startsWith('npc_')

/**
 * The NPC as a character, with its gear and equipped slots. Blank quality and
 * material stay blank here; they are rolled when the NPC joins.
 */
export const npcCharacter = (
	npcId: string,
	npc: Npc,
	items: Map<string, ItemDef>,
): PlayerCharacter => {
	const gear = (npc.inventory ?? []).filter((g) => items.has(g.itemId))
	const equipment: Equipment = Object.fromEntries(
		gear.flatMap((g) => (g.slot ? [[g.slot, g.uid]] : [])),
	)
	return {
		id: recruitId(npcId),
		name: npc.name,
		gender: npc.gender,
		raceId: npc.raceId,
		classes: structuredClone(npc.classes),
		skills: structuredClone(npc.skills),
		joinLevels: Object.fromEntries(
			(npc.classes ?? []).map((c) => [c.classId, c.level]),
		),
		deityId: npc.deityId,
		spellIds: structuredClone(npc.spellIds),
		xp: 0,
		age: npc.age,
		hp: { current: npc.hp, max: npc.hp },
		sp: { current: npc.sp, max: npc.sp },
		attributes: { ...npc.attributes },
		// Joins at the end of the formation; the party is renumbered then.
		order: Number.MAX_SAFE_INTEGER,
		statuses: [],
		inventory: gear.map(({ uid, itemId, quantity, qualifiers }) => ({
			uid,
			itemId,
			// Ammo always shows a count, so one left blank is 1.
			...((quantity !== undefined || items.get(itemId)?.ammoType) && {
				quantity: quantity ?? 1,
			}),
			...(qualifiers && { qualifiers }),
		})),
		equipment,
		...(npc.currency && { currency: { ...npc.currency } }),
	}
}

/**
 * Who an innkeeper offers now: the flag is set and they haven't joined yet. A
 * flag counts as set as it does for an interaction (DATA-MODEL.md 4.9).
 */
export const openRecruits = (
	recruits: Recruit[],
	flags: Record<string, FlagValue>,
	joinedIds: Set<string>,
	npcs: Map<string, Npc>,
	items: Map<string, ItemDef>,
): PlayerCharacter[] =>
	recruits.flatMap(({ npcId, flag }) => {
		const npc = npcs.get(npcId)
		const value = flags[flag]
		if (!npc || value === undefined || value === false) return []
		if (joinedIds.has(recruitId(npcId))) return []
		return [npcCharacter(npcId, npc, items)]
	})
