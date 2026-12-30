import type { Action, CharacterClass, CharacterStat } from '@shared/types'
import type { Attributes, PlayerCharacter } from '@/types'
import { ATTRIBUTE_EFFECTS, DEFAULT_HP } from '@/constants'
import type { ModifierTable } from '@/constants'
import { addXp } from './character'
import { isRecruit } from './recruits'
import { hasStatus, withoutStatus } from './status'

export type ModifyAttribute = Extract<Action, { type: 'MODIFY_ATTRIBUTE' }>

const ATTRIBUTES: readonly CharacterStat[] = [
	'strength',
	'dexterity',
	'intelligence',
	'wisdom',
	'personality',
	'speed',
	'constitution',
]

const clamp = (value: number, min: number, max: number) =>
	Math.min(max, Math.max(min, value))

export interface StatChange {
	character: PlayerCharacter
	/** One line for the event log. */
	message: string
}

/**
 * Applies a MODIFY_ATTRIBUTE to one character without mutating it
 * (DATA-MODEL 4.4). Permanent changes only. Returns undefined for the stats
 * the game has no home for yet: `level`.
 */
export const applyStatChange = (
	character: PlayerCharacter,
	action: ModifyAttribute,
	classDefs: ClassDefs,
): StatChange | undefined => {
	const change = changeStat(character, action, classDefs)
	if (!change) return change
	// Any healing brings an unconscious character round ([Status 3]).
	const next = change.character
	if (!hasStatus(character, 'unconscious') || next.hp.current <= 0) {
		return change
	}
	return {
		character: {
			...next,
			statuses: withoutStatus(next.statuses ?? [], 'unconscious'),
		},
		message: `${change.message} ${next.name} comes round.`,
	}
}

const changeStat = (
	character: PlayerCharacter,
	action: ModifyAttribute,
	classDefs: ClassDefs,
): StatChange | undefined => {
	const { attribute, amount } = action
	const name = character.name

	if (attribute === 'hp' || attribute === 'sp') {
		const label = attribute.toUpperCase()
		const bar = character[attribute]
		if (action.bar === 'max') {
			// A bigger (or smaller) maximum moves the current value with it.
			const max = Math.max(1, bar.max + amount)
			const current = clamp(bar.current + amount, 0, max)
			return {
				character: { ...character, [attribute]: { current, max } },
				message: `${name}'s max ${label} ${amount >= 0 ? 'rises' : 'falls'} by ${Math.abs(amount)}.`,
			}
		}
		const current = clamp(bar.current + amount, 0, bar.max)
		const applied = current - bar.current
		return {
			character: { ...character, [attribute]: { ...bar, current } },
			message:
				applied === 0
					? `${name} feels no different.`
					: `${name} ${applied > 0 ? 'recovers' : 'loses'} ${Math.abs(applied)} ${label}.`,
		}
	}

	if (attribute === 'xp') {
		return {
			character: addXp(character, amount),
			message: `${name} ${amount >= 0 ? 'gains' : 'loses'} ${Math.abs(amount)} XP.`,
		}
	}

	if (ATTRIBUTES.includes(attribute)) {
		const key = attribute as keyof Attributes
		const value = Math.max(0, character.attributes[key] + amount)
		const attributes = { ...character.attributes, [key]: value }
		let message = `${name}'s ${attribute} ${amount >= 0 ? 'rises' : 'falls'} by ${Math.abs(amount)}.`
		// Constitution moves the maximum hit points with it ([Attributes 4]).
		const next = withHitPointChange(
			character,
			{ ...character, attributes },
			classDefs,
		)
		const change = next.hp.max - character.hp.max
		if (change !== 0) {
			message += ` Max HP ${change > 0 ? 'rises' : 'falls'} by ${Math.abs(change)}.`
		}
		// A casting attribute moves the spell points too ([Classes 22]).
		const cast = withSpellPointChange(character, next, classDefs)
		const spChange = cast.sp.max - character.sp.max
		if (spChange !== 0) {
			message += ` Max SP ${spChange > 0 ? 'rises' : 'falls'} by ${Math.abs(spChange)}.`
		}
		return { character: cast, message }
	}

	return undefined
}

/** The modifier a value earns in a `ModifierTable` (constants/attributes.ts). */
export const tableModifier = (table: ModifierTable, value: number): number => {
	let modifier = table[0][1]
	for (const [min, mod] of table) {
		if (value >= min) modifier = mod
	}
	return modifier
}

/**
 * A new character's maximum hit points ([Attributes 4]): a flat `DEFAULT_HP`
 * plus what constitution adds or takes away. Never below 1. A PC keeps these
 * on taking a class.
 */
export const maxHitPoints = (attributes: Attributes): number =>
	Math.max(1, DEFAULT_HP + conHpBonus(attributes))

const conHpBonus = ({ constitution }: Attributes): number =>
	tableModifier(ATTRIBUTE_EFFECTS.constitution.hp, constitution)

type ClassDefs = Map<
	string,
	Pick<CharacterClass, 'hpPerLevel' | 'spPerLevel' | 'spAttribute'>
>

/**
 * The hit points classes give ([Classes 17], tools DATA-MODEL.md 21.2): each
 * level is the class's number plus the constitution bonus. With several classes
 * each gives half, and the total is rounded down once.
 */
export const classHitPoints = (
	{ classes = [], attributes }: PlayerCharacter,
	classDefs: ClassDefs,
): number => {
	const total = classes.reduce(
		(sum, c) =>
			sum +
			c.level *
				((classDefs.get(c.classId)?.hpPerLevel ?? 0) + conHpBonus(attributes)),
		0,
	)
	return classes.length > 1 ? Math.floor(total / 2) : total
}

/**
 * `after` (new attributes or classes) with its hit points moved by what that is
 * worth over `before`. A recruit never had level 0, so only their classes count.
 * One who is down stays down.
 */
export const withHitPointChange = (
	before: PlayerCharacter,
	after: PlayerCharacter,
	classDefs: ClassDefs,
): PlayerCharacter => {
	const built = (c: PlayerCharacter) =>
		(isRecruit(c) ? 0 : maxHitPoints(c.attributes)) +
		classHitPoints(c, classDefs)
	const change = built(after) - built(before)
	const max = Math.max(1, before.hp.max + change)
	const current =
		before.hp.current > 0
			? clamp(before.hp.current + change, 1, max)
			: before.hp.current
	return { ...after, hp: { current, max } }
}

/**
 * The spell points classes give ([Classes 22], tools DATA-MODEL.md 21.4): each
 * level of a casting class is its number plus the bonus of its casting
 * attribute, from the same table as hit points.
 */
export const classSpellPoints = (
	{ classes = [], attributes }: PlayerCharacter,
	classDefs: ClassDefs,
): number =>
	classes.reduce((sum, c) => {
		const { spPerLevel, spAttribute } = classDefs.get(c.classId) ?? {}
		if (!spPerLevel || !spAttribute) return sum
		const bonus = tableModifier(
			ATTRIBUTE_EFFECTS.constitution.hp,
			attributes[spAttribute],
		)
		return sum + c.level * Math.max(0, spPerLevel + bonus)
	}, 0)

/**
 * `after` with its spell points moved by what its classes are worth over
 * `before`, so SP typed on a recruit stays.
 */
export const withSpellPointChange = (
	before: PlayerCharacter,
	after: PlayerCharacter,
	classDefs: ClassDefs,
): PlayerCharacter => {
	const change =
		classSpellPoints(after, classDefs) - classSpellPoints(before, classDefs)
	const max = Math.max(0, before.sp.max + change)
	const current = clamp(before.sp.current + change, 0, max)
	return { ...after, sp: { current, max } }
}
