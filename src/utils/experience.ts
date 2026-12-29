import type { CharacterClass } from '@shared/types'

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
