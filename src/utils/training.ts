import type { CharacterClass, FlagValue, Race } from '@shared/types'
import type { Attributes, PlayerCharacter } from '@/types'
import {
	DEFAULT_ATTRIBUTES,
	KEEP_BONUS_POINTS,
	RACE_MAX_STAT,
	RACE_MIN_STAT,
	RESET_POINTS,
	RESET_STAT,
	STARTING_CLASS_POINTS,
} from '@/constants/player'
import { maxHitPoints } from './stats'
import { bronzeOf, wealth, type Price } from './trade'

// Taking a class and buying skills at a trainer ([Trainers 12], tools DATA-MODEL.md 24.5).

/**
 * Class points are one pool for the party ([Classes 10]). The global flag
 * `classPoints` is the total a quest has unlocked, `classPointsSpent` what has
 * been used.
 */
export const classPointsLeft = ({
	classPoints,
	classPointsSpent,
}: Record<string, FlagValue>): number =>
	(typeof classPoints === 'number' ? classPoints : STARTING_CLASS_POINTS) -
	(typeof classPointsSpent === 'number' ? classPointsSpent : 0)

/** Why this character can't take this class, or undefined if they can. */
export const classRefusal = (
	character: PlayerCharacter,
	def: CharacterClass,
	points: number,
): string | undefined => {
	// One class per character for now ([Trainers 3]).
	if (character.classes?.length) return 'Already has a class.'
	if (character.xp < 0) return `Not enough experience (${character.xp} XP).`
	if (points < def.pointCost) return 'Not enough class points.'
	return undefined
}

export type AttributeOfferMode = 'keep' | 'reset'

export interface AttributeSpread {
	values: Attributes
	min: Attributes
	max: Attributes
	// Every point of `values` comes out of this; what is left is to be spent.
	total: number
}

/**
 * The attributes offered with a first class ([Trainers 5], tools
 * DATA-MODEL.md 24.5): the current ones plus bonus points, or a reset. Each
 * starts within the race's creation limits and at least the class's minimum,
 * which is paid for out of the points.
 */
export const attributeSpread = (
	mode: AttributeOfferMode,
	current: Attributes,
	race: Race | undefined,
	def: CharacterClass,
): AttributeSpread => {
	const keys = Object.keys(DEFAULT_ATTRIBUTES) as (keyof Attributes)[]
	const values = { ...current }
	const min = { ...current }
	const max = { ...current }
	let total = mode === 'keep' ? KEEP_BONUS_POINTS : RESET_POINTS
	for (const key of keys) {
		const base = mode === 'keep' ? current[key] : RESET_STAT
		total += base
		max[key] = race?.attributes?.[key]?.max ?? RACE_MAX_STAT
		min[key] = Math.max(
			race?.attributes?.[key]?.min ?? RACE_MIN_STAT,
			def.minimums?.[key] ?? 0,
		)
		values[key] = Math.max(min[key], Math.min(max[key], base))
	}
	return { values, min, max, total }
}

/**
 * The character with new attributes. Hit points move with constitution; one
 * who is down stays down.
 */
export const withAttributes = (
	character: PlayerCharacter,
	attributes: Attributes,
): PlayerCharacter => {
	const change = maxHitPoints(attributes) - maxHitPoints(character.attributes)
	const max = Math.max(1, character.hp.max + change)
	const current =
		character.hp.current > 0
			? Math.max(1, Math.min(max, character.hp.current + change))
			: character.hp.current
	return { ...character, attributes, hp: { current, max } }
}

/** The character at level 1 in the class; their XP moves into it. */
export const withClass = (
	character: PlayerCharacter,
	classId: string,
): PlayerCharacter => ({
	...character,
	classes: [{ classId, level: 1, xp: character.xp }],
})

/**
 * Why this character can't buy this skill, or undefined if they can.
 * `taughtClasses` are the character's classes that this trainer teaches.
 */
export const skillRefusal = (
	character: PlayerCharacter,
	skillId: string,
	taughtClasses: CharacterClass[],
	price: Price | undefined,
): string | undefined => {
	if (character.skills?.some((s) => s.skillId === skillId)) {
		return 'Already known.'
	}
	if (!character.classes?.length) return 'Take a class first.'
	if (!taughtClasses.some((c) => c.skillIds?.includes(skillId))) {
		return 'Not for your class.'
	}
	if (!price) return 'No price set.'
	if (wealth(character) < bronzeOf(price)) return 'Not enough money.'
	return undefined
}

/** The character knowing the skill, at level 1 (one point). */
export const withSkill = (
	character: PlayerCharacter,
	skillId: string,
): PlayerCharacter => ({
	...character,
	skills: [...(character.skills ?? []), { skillId, points: 1 }],
})
