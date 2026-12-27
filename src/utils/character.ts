import type { CharacterClass, FlagValue, Race } from '@shared/types'
import type { PlayerCharacter } from '@/types'
import { STARTING_PARTY_LIMIT } from '@/constants/rooms'

export const generateCharacterId = () => {
	return `char-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`
}

/**
 * A race's name, from its `_id` or its business `id`. The player never sees
 * either, so a race that can't be found is `Unknown`.
 */
export const raceName = (races: Map<string, Race>, race: string): string =>
	races.get(race)?.name ??
	[...races.values()].find((r) => r.id === race.toUpperCase())?.name ??
	'Unknown'

/** A race's `_id`, from its `_id` or business `id`. An unknown value is kept. */
export const raceRef = (races: Map<string, Race>, race: string): string =>
	races.has(race)
		? race
		: ([...races].find(([, r]) => r.id === race.toUpperCase())?.[0] ?? race)

/**
 * The most the party can hold ([NPCs 8]): the global flag `partyPoints`, which
 * a quest sets, or the starting limit while it isn't a number.
 */
export const partyLimit = ({
	partyPoints,
}: Record<string, FlagValue>): number =>
	typeof partyPoints === 'number' ? partyPoints : STARTING_PARTY_LIMIT

/** `3`, or `3/2` with two classes. No class is level 0. */
export const levelText = ({ classes }: Partial<PlayerCharacter>): string =>
	classes?.map((c) => c.level).join('/') || '0'

/** XP by class, `150/150` with two. With no class it is the character's own. */
export const xpText = ({ classes, xp }: PlayerCharacter): string =>
	classes?.length ? classes.map((c) => c.xp).join('/') : String(xp)

/**
 * XP gained (or lost) by a character. Classes split it evenly, each share
 * rounded up like a party's share of a fight ([Classes 8]).
 */
export const addXp = (
	character: PlayerCharacter,
	amount: number,
): PlayerCharacter => {
	const { classes } = character
	if (!classes?.length) return { ...character, xp: character.xp + amount }
	const share = Math.ceil(amount / classes.length)
	return {
		...character,
		classes: classes.map((c) => ({ ...c, xp: c.xp + share })),
	}
}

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

/** The level spells are cast at: that of the class that casts, or 0. */
export const casterLevel = (
	defs: Map<string, CharacterClass>,
	{ classes }: PlayerCharacter,
): number =>
	Math.max(
		0,
		...(classes ?? [])
			.filter((c) => defs.get(c.classId)?.id === 'CLERIC')
			.map((c) => c.level),
	)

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
