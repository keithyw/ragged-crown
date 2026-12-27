import type { CellKey, Placement } from '@shared/types'
import type {
	MerchantRuntime,
	PartyBuff,
	PartyLight,
	PlayerCharacter,
	Position,
} from '@/types'

export type FlagValue = boolean | string | number

/** A saved game ([Game 41], tools DATA-MODEL.md 25). The title identifies it. */
export interface SaveGame {
	/** The game version that wrote it. */
	version: number
	title: string
	savedAt: number
	/** Zone `_id`s throughout. */
	currentZoneId: string
	playerPosition: Position
	entryStack: { zoneId: string; pos: Position }[]
	/** What changed in each visited zone. */
	zones: Record<string, ZoneChanges>
	zoneFlags: Record<string, Record<string, Record<string, FlagValue>>>
	globalFlags: Record<string, FlagValue>
	interactionRuns: Record<string, number>
	beatenEncounters: Record<string, true>
	merchantRuntimes: Record<string, MerchantRuntime>
	heardRumors: Record<string, string[]>
	minutes: number
	/** Absent in saves made before spell lights ([Spells 8]). */
	partyLight?: PartyLight | null
	/** Absent in saves made before buffs ([Spells 9]). */
	partyBuff?: PartyBuff | null
	party: PlayerCharacter[]
	innRosters: Record<string, PlayerCharacter[]>
}

/** What the player changed in one zone, by placement `uid` ([Game 41]). */
export interface ZoneChanges {
	/** Authored placements that are gone. */
	removed: string[]
	/**
	 * Things the player moved or the game made, bottom to top within a cell.
	 * `added` is the whole placement, for one the zone never had; a moved one
	 * is read from today's zone.
	 */
	placed: { cell: CellKey; uid: string; added?: Placement }[]
	/** Placements switched to their second look. */
	altLook: string[]
}
