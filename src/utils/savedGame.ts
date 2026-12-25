import { GAME_VERSION } from '@/constants/version'
import type { ItemDef, Placement } from '@shared/types'
import type { PlayerCharacter, SaveGame, ZoneChanges } from '@/types'
import type { PlacementMap } from '@/utils/placements'
import { zoneChanges } from '@/utils/zoneChanges'

/** Titles match whatever their capitals and surrounding spaces. */
export const sameTitle = (a: string, b: string): boolean =>
	a.trim().toLowerCase() === b.trim().toLowerCase()

/** What a save is built from: the game store's state. */
export type SaveSource = Omit<
	SaveGame,
	'version' | 'title' | 'savedAt' | 'currentZoneId' | 'zones'
> & {
	currentZone: { _id: string }
	runtimePlacements: PlacementMap
	zoneRuntimes: Record<string, PlacementMap>
}

export const buildSave = async (
	source: SaveSource,
	title: string,
	savedAt: number,
	authoredOf: (zoneId: string) => Promise<PlacementMap>,
): Promise<SaveGame> => {
	const runtimes = {
		...source.zoneRuntimes,
		[source.currentZone._id]: source.runtimePlacements,
	}
	const zones = await Promise.all(
		Object.entries(runtimes).map(async ([zoneId, runtime]) => [
			zoneId,
			zoneChanges(await authoredOf(zoneId), runtime),
		]),
	)
	return {
		version: GAME_VERSION,
		title: title.trim(),
		savedAt,
		currentZoneId: source.currentZone._id,
		playerPosition: source.playerPosition,
		entryStack: source.entryStack,
		zones: Object.fromEntries(zones),
		zoneFlags: source.zoneFlags,
		globalFlags: source.globalFlags,
		interactionRuns: source.interactionRuns,
		beatenEncounters: source.beatenEncounters,
		merchantRuntimes: source.merchantRuntimes,
		heardRumors: source.heardRumors,
		partyLimit: source.partyLimit,
		minutes: source.minutes,
		party: source.party,
		innRosters: source.innRosters,
	}
}

/** `MM/DD/YYYY HH:MM:SS am/pm`, local time. */
export const formatSavedAt = (savedAt: number): string => {
	const date = new Date(savedAt)
	const two = (n: number) => String(n).padStart(2, '0')
	const hours = date.getHours()
	return (
		`${two(date.getMonth() + 1)}/${two(date.getDate())}/${date.getFullYear()} ` +
		`${two(hours % 12 || 12)}:${two(date.getMinutes())}:${two(date.getSeconds())} ` +
		(hours < 12 ? 'am' : 'pm')
	)
}

/**
 * The steps that bring an older save up to date (tools DATA-MODEL.md 25.3).
 * `UPGRADES[n]` takes version n + 1 to n + 2. Add one only when old progress
 * must be translated, and raise `GAME_VERSION` with it.
 */
const UPGRADES: ((save: SaveGame) => SaveGame)[] = []

export const upgradeSave = (save: SaveGame): SaveGame => {
	let upgraded = save
	for (let v = save.version; v < GAME_VERSION; v++) {
		upgraded = { ...(UPGRADES[v - 1]?.(upgraded) ?? upgraded), version: v + 1 }
	}
	return upgraded
}

/** Drops things the game made whose def no longer exists. */
export const withoutMissingAdded = (
	changes: ZoneChanges,
	exists: (placement: Placement) => boolean,
): ZoneChanges => ({
	...changes,
	placed: changes.placed.filter((p) => !p.added || exists(p.added)),
})

/** Drops carried items that no longer exist, and their equipment marks. */
export const withoutMissingItems = (
	character: PlayerCharacter,
	items: Map<string, ItemDef>,
): PlayerCharacter => {
	if (!character.inventory) return character
	const inventory = character.inventory.filter((e) => items.has(e.itemId))
	if (inventory.length === character.inventory.length) return character
	const kept = new Set(inventory.map((e) => e.uid))
	const equipment = Object.fromEntries(
		Object.entries(character.equipment ?? {}).filter(([, uid]) =>
			kept.has(uid),
		),
	)
	// A brooch is pinned to a cloak (DATA-MODEL.md 7).
	if (!equipment.cloak) delete equipment.brooch
	return { ...character, inventory, equipment }
}
