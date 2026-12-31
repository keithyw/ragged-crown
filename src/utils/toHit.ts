import {
	ATTRIBUTE_EFFECTS,
	BASE_ATTACK_DICE,
	HIT_CHANCE_PER_LEVEL,
	MONSTER_LEVELS_PER_ATTACK_DIE,
	STARTER_ATTACK_BONUS,
	UNSKILLED_ATTACK_PENALTY,
	WEAPON_QUALITY_TO_HIT,
} from '@/constants'
import type { CharacterClass, Skill } from '@shared/types'
import type { PlayerCharacter } from '@/types'
import type { AttackWeapon } from './equipment'
import { tableModifier } from './stats'

/** What an attacker rolls: a number of d6, a flat bonus, and their level. */
export type AttackRoll = { dice: number; bonus: number; level: number }

/**
 * A character's attack roll with this weapon (undefined = bare hands, which no
 * skill covers). The best covering skill and the best class count; they don't
 * add up across several. The total also takes strength (melee) or dexterity
 * (shots and throws) and the weapon's quality ([Combat 47]).
 */
export const characterAttackRoll = (
	character: Pick<PlayerCharacter, 'attributes' | 'classes' | 'skills'>,
	weapon: Pick<AttackWeapon, 'type' | 'qualifiers' | 'ammo'> | undefined,
	isThrow: boolean,
	skillDefs: Map<string, Pick<Skill, 'weaponTypes'>>,
	classDefs: Map<string, Pick<CharacterClass, 'levelsPerAttackDie'>>,
): AttackRoll => {
	const points = (character.skills ?? []).flatMap((s) =>
		weapon?.type && skillDefs.get(s.skillId)?.weaponTypes?.includes(weapon.type)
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
	const attribute = isThrow || weapon?.ammo ? 'dexterity' : 'strength'
	const quality = weapon?.qualifiers?.quality
	return {
		dice: BASE_ATTACK_DICE + Math.max(0, ...points) + Math.max(0, ...classDice),
		bonus:
			(unskilled ? UNSKILLED_ATTACK_PENALTY : 0) +
			(classes.length === 0 ? STARTER_ATTACK_BONUS : 0) +
			tableModifier(
				ATTRIBUTE_EFFECTS[attribute].toHit,
				character.attributes[attribute],
			) +
			((quality && WEAPON_QUALITY_TO_HIT[quality]) || 0),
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
