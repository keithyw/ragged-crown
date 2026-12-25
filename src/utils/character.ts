import type { Race } from '@shared/types'

export const generateCharacterId = () => {
	return `char-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`
}

/**
 * A race's name, from its `_id` (an authored NPC's `raceId`) or its business
 * `id` (what a created character stores). An unknown value is shown as it is.
 */
export const raceName = (races: Map<string, Race>, race: string): string =>
	races.get(race)?.name ??
	[...races.values()].find((r) => r.id === race.toUpperCase())?.name ??
	race
