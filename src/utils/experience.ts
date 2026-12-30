import type { CharacterClass } from '@shared/types'
import type { PlayerCharacter } from '@/types'

// The XP chart (tools DATA-MODEL.md 21.1, [Classes 16]).

/** Going from level N to N+1 costs N times this, before the class's share. */
const XP_STEP = 1000

/** From this level on every level costs the same. */
const XP_FLAT_LEVEL = 11

/** The total XP a class needs to be at `level`. Level 1 is 0. */
export const xpForLevel = (
	{ xpPercent }: Pick<CharacterClass, 'xpPercent'>,
	level: number,
): number => {
	let total = 0
	for (let from = 1; from < level; from++) {
		total += Math.min(from, XP_FLAT_LEVEL) * XP_STEP
	}
	return (total * xpPercent) / 100
}

/**
 * The XP still needed for the next level, one figure per class in the order the
 * character holds them, 0 once ready ([Classes 21]). With no class it is what
 * is missing to reach 0. A class that can't be looked up has no figure.
 */
export const xpToNextLevel = (
	defs: Map<string, CharacterClass>,
	{ classes, xp }: PlayerCharacter,
): (number | undefined)[] => {
	if (!classes?.length) return [Math.max(0, -xp)]
	return classes.map((c) => {
		const def = defs.get(c.classId)
		return def && Math.max(0, xpForLevel(def, c.level + 1) - c.xp)
	})
}

/** `550`, `Ready to level / 105` with two classes. */
export const nextLevelText = (
	defs: Map<string, CharacterClass>,
	character: PlayerCharacter,
): string =>
	xpToNextLevel(defs, character)
		.map((needed) => (needed === 0 ? 'Ready to level' : (needed ?? '?')))
		.join(' / ')

export const isReadyToLevel = (
	defs: Map<string, CharacterClass>,
	character: PlayerCharacter,
): boolean => xpToNextLevel(defs, character).includes(0)
