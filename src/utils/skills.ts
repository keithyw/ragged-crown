import type {
	CharacterClass,
	Skill,
	SkillCategory,
	SkillPointPool,
} from '@shared/types'
import type { PlayerCharacter } from '@/types'
import { SKILL_BONUS_STAT } from '@/constants/player'
import { SKILL_CATEGORIES, SKILL_CHECK_DIE } from '@/constants/skills'

/**
 * A non-weapon skill check ([Character Skills 14]): one die per level, added
 * up. It succeeds if the total reaches the target number.
 */
export const rollSkillCheck = (
	level: number,
	targetNumber: number,
	rand: () => number = Math.random,
): { total: number; success: boolean } => {
	let total = 0
	for (let i = 0; i < level; i++) {
		total += Math.floor(rand() * SKILL_CHECK_DIE) + 1
	}
	return { total, success: total >= targetNumber }
}

// Skill points ([Classes 19], tools DATA-MODEL.md 21.3). What a character has
// earned is worked out from their levels; only what they spent is stored.

export type SkillPoints = Record<SkillPointPool, number>

/** Raises chosen but not confirmed: skill `_id` to how many levels. */
export type SkillRaises = Record<string, number>

/**
 * Unspent points by pool. Never below 0: after an attribute drops, the debt
 * comes out of later points and no skill is lowered.
 */
export const skillPointsLeft = (
	{ classes = [], attributes, joinLevels, spentSkillPoints }: PlayerCharacter,
	classDefs: Map<string, CharacterClass>,
): SkillPoints => {
	const earned: SkillPoints = {
		weapons: 0,
		academic: 0,
		spiritual: 0,
		sleightOfHand: 0,
		free: 0,
	}
	let levels = 0
	for (const { classId, level } of classes) {
		// A recruit earns only for the levels gained after joining.
		const gained = Math.max(0, level - (joinLevels?.[classId] ?? 0))
		levels += gained
		const split = classDefs.get(classId)?.skillPoints ?? {}
		for (const [pool, points] of Object.entries(split)) {
			earned[pool as SkillPointPool] += gained * points
		}
	}
	// A high attribute adds to its own category, for every level held.
	for (const { category, attribute } of SKILL_CATEGORIES) {
		if (attributes[attribute] >= SKILL_BONUS_STAT) earned[category] += levels
	}
	for (const pool of Object.keys(earned) as SkillPointPool[]) {
		earned[pool] = Math.max(0, earned[pool] - (spentSkillPoints?.[pool] ?? 0))
	}
	return earned
}

export const totalSkillPoints = (points: SkillPoints): number =>
	Object.values(points).reduce((sum, p) => sum + p, 0)

/** Raising a skill costs the new level. */
const raiseCost = (from: number, raises: number): number => {
	let cost = 0
	for (let i = 1; i <= raises; i++) cost += from + i
	return cost
}

/**
 * What the raises cost, per pool: each category pays from its own points first,
 * then free ones. Undefined if there aren't enough.
 */
export const skillSpend = (
	character: PlayerCharacter,
	raises: SkillRaises,
	skillDefs: Map<string, Skill>,
	left: SkillPoints,
): SkillPoints | undefined => {
	const cost: Partial<Record<SkillCategory, number>> = {}
	for (const { skillId, points } of character.skills ?? []) {
		const category = skillDefs.get(skillId)?.category
		if (!category || !raises[skillId]) continue
		cost[category] = (cost[category] ?? 0) + raiseCost(points, raises[skillId])
	}
	const spend: SkillPoints = {
		weapons: 0,
		academic: 0,
		spiritual: 0,
		sleightOfHand: 0,
		free: 0,
	}
	for (const { category } of SKILL_CATEGORIES) {
		const total = cost[category] ?? 0
		spend[category] = Math.min(total, left[category])
		spend.free += total - spend[category]
	}
	return spend.free <= left.free ? spend : undefined
}

/** The character with the raises made permanent, or undefined if too dear. */
export const withRaisedSkills = (
	character: PlayerCharacter,
	raises: SkillRaises,
	skillDefs: Map<string, Skill>,
	classDefs: Map<string, CharacterClass>,
): PlayerCharacter | undefined => {
	const left = skillPointsLeft(character, classDefs)
	const spend = skillSpend(character, raises, skillDefs, left)
	if (!spend) return undefined
	const spent = { ...character.spentSkillPoints }
	for (const [pool, points] of Object.entries(spend)) {
		const key = pool as SkillPointPool
		if (points) spent[key] = (spent[key] ?? 0) + points
	}
	return {
		...character,
		spentSkillPoints: spent,
		skills: character.skills?.map((s) => ({
			...s,
			points: s.points + (raises[s.skillId] ?? 0),
		})),
	}
}
