import type { CharacterClass, FlagValue } from '@shared/types'
import type { PlayerCharacter } from '@/types'
import { STARTING_CLASS_POINTS } from '@/constants/player'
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
