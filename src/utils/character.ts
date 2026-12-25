import type { CharacterClass, Race } from '@shared/types'
import type { PlayerCharacter } from '@/types'

export const generateCharacterId = () => {
	return `char-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`
}

/**
 * A race's name, from its `_id` or its business `id`. An unknown value is shown
 * as it is.
 */
export const raceName = (races: Map<string, Race>, race: string): string =>
	races.get(race)?.name ??
	[...races.values()].find((r) => r.id === race.toUpperCase())?.name ??
	race

/** A race's `_id`, from its `_id` or business `id`. An unknown value is kept. */
export const raceRef = (races: Map<string, Race>, race: string): string =>
	races.has(race)
		? race
		: ([...races].find(([, r]) => r.id === race.toUpperCase())?.[0] ?? race)

/** `3`, or `3/2` with two classes. No class is level 0. */
export const levelText = ({ classes }: Partial<PlayerCharacter>): string =>
	classes?.map((c) => c.level).join('/') || '0'

/** `fighter/cleric`, empty with no class. */
export const classNames = (
	defs: Map<string, CharacterClass>,
	{ classes }: PlayerCharacter,
): string =>
	(classes ?? []).flatMap((c) => defs.get(c.classId)?.name ?? []).join('/')

/** Only the CLERIC class casts for now, by its business `id`. */
export const canCast = (
	defs: Map<string, CharacterClass>,
	{ classes }: PlayerCharacter,
): boolean =>
	classes?.some((c) => defs.get(c.classId)?.id === 'CLERIC') ?? false

/** The character as it was stored before [NPCs 6]. */
type OldCharacter = Partial<PlayerCharacter> & {
	race?: string
	class?: string
	level?: number
}

/** Brings a stored character up to date; a current one comes back the same. */
export const upgradeCharacter = (
	character: PlayerCharacter,
	races: Map<string, Race>,
): PlayerCharacter => {
	const upgraded: OldCharacter = { ...character }
	upgraded.raceId = raceRef(races, upgraded.raceId ?? upgraded.race ?? 'HUMAN')
	delete upgraded.race
	delete upgraded.class
	delete upgraded.level
	return upgraded as PlayerCharacter
}
