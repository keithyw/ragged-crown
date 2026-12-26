import {
	BASE_ATTACK_DICE,
	HIT_CHANCE_PER_LEVEL,
	MONSTER_LEVELS_PER_ATTACK_DIE,
	UNSKILLED_ATTACK_PENALTY,
} from '@/constants'
import type { CharacterClass, Skill, WeaponType } from '@shared/types'
import type { PlayerCharacter } from '@/types'

/** What an attacker rolls: a number of d6, a flat bonus, and their level. */
export type AttackRoll = { dice: number; bonus: number; level: number }

/**
 * A character's attack roll with a weapon of this type (undefined = bare
 * hands, which no skill covers). The best covering skill and the best class
 * count; they don't add up across several.
 */
export const characterAttackRoll = (
	character: Pick<PlayerCharacter, 'classes' | 'skills'>,
	weaponType: WeaponType | undefined,
	skillDefs: Map<string, Pick<Skill, 'weaponTypes'>>,
	classDefs: Map<string, Pick<CharacterClass, 'levelsPerAttackDie'>>,
): AttackRoll => {
	const points = (character.skills ?? []).flatMap((s) =>
		weaponType && skillDefs.get(s.skillId)?.weaponTypes.includes(weaponType)
			? [s.points]
			: [],
	)
	const classes = character.classes ?? []
	const classDice = classes.map((c) => {
		const per = classDefs.get(c.classId)?.levelsPerAttackDie
		return per ? Math.floor(c.level / per) : 0
	})
	// With no class there is no penalty for lacking the skill.
	const unskilled = classes.length > 0 && points.length === 0
	return {
		dice: BASE_ATTACK_DICE + Math.max(0, ...points) + Math.max(0, ...classDice),
		bonus: unskilled ? UNSKILLED_ATTACK_PENALTY : 0,
		level: Math.max(0, ...classes.map((c) => c.level)),
	}
}

export const monsterAttackRoll = (level = 0): AttackRoll => ({
	dice: BASE_ATTACK_DICE + Math.floor(level / MONSTER_LEVELS_PER_ATTACK_DIE),
	bonus: 0,
	level,
})

/**
 * Hit or blocked. First the automatic hit every attacker has by level, then
 * the dice: the total has to reach the defense value.
 */
export const rollToHit = (
	{ dice, bonus, level }: AttackRoll,
	defense: number,
	rand: () => number = Math.random,
): boolean => {
	if (rand() < Math.max(1, level) * HIT_CHANCE_PER_LEVEL) return true
	let total = bonus
	for (let i = 0; i < dice; i++) total += Math.floor(rand() * 6) + 1
	return total >= defense
}
