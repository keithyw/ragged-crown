import type {
	CharacterClass,
	Spell,
	SpellEffect,
	SpellEffectType,
	SpellEffectUse,
} from '@shared/types'
import type { PartyLight, PlayerCharacter } from '@/types'
import { casterLevel } from './character'
import { applyStatChange } from './stats'
import { hasStatus } from './status'

// Casting a spell ([Spells 5], tools DATA-MODEL.md 23). Nothing here knows
// about combat or the map.

export interface SpellContent {
	effects: Map<string, SpellEffect>
	effectTypes: Map<string, SpellEffectType>
}

/** What an effect does is read from its types' business `id`. */
const hasType = (
	use: SpellEffectUse,
	type: 'HEALING' | 'LIGHT',
	{ effects, effectTypes }: SpellContent,
): boolean =>
	effects
		.get(use.effectId)
		?.typeIds.some((id) => effectTypes.get(id)?.id === type) ?? false

/** Minutes a timed spell lasts at this level; 0 for any other. */
const castMinutes = (spell: Spell, level: number): number =>
	typeof spell.duration === 'number'
		? spell.duration + (spell.durationPerLevel ?? 0) * level
		: 0

/** A light on the party, which needs no target ([Spells 8]). */
export const isLightSpell = (spell: Spell, content: SpellContent): boolean =>
	!!spell.light &&
	castMinutes(spell, 1) > 0 &&
	spell.effects.every((use) => hasType(use, 'LIGHT', content))

/** The light it casts: +1 radius at level 1 and every `everyLevels` after. */
const lightOf = (spell: Spell, level: number): PartyLight | undefined => {
	if (!spell.light) return
	const { radius, everyLevels, maxRadius } = spell.light
	const grown = radius + (everyLevels ? Math.ceil(level / everyLevels) : 0)
	return {
		radius: Math.min(grown, maxRadius ?? grown),
		minutes: castMinutes(spell, level),
	}
}

/** Light, and healing one character; other spells aren't offered yet. */
export const canBeCast = (spell: Spell, content: SpellContent): boolean =>
	isLightSpell(spell, content) ||
	spell.effects.every(
		(use) =>
			hasType(use, 'HEALING', content) &&
			(spell.target ?? content.effects.get(use.effectId)?.target) ===
				'character',
	)

/** The levels the caster can choose: their caster level, and what SP pays for. */
export const maxCastLevel = (
	classes: Map<string, CharacterClass>,
	caster: PlayerCharacter,
	spell: Spell,
): number => {
	const level = casterLevel(classes, caster)
	return spell.spCost > 0
		? Math.min(level, Math.floor(caster.sp.current / spell.spCost))
		: level
}

/** (base roll + bonus + perLevel x level), times the level if the spell says. */
const rollAmount = (
	{ amount }: SpellEffectUse,
	level: number,
	rand: () => number,
): number => {
	if (!amount) return 0
	let roll = 0
	for (let i = 0; i < amount.base.count; i++) {
		roll += Math.floor(rand() * amount.base.die) + 1
	}
	const total = roll + (amount.bonus ?? 0) + (amount.perLevel ?? 0) * level
	return amount.timesLevel ? total * level : total
}

export interface Cast {
	casterId: string
	/** Absent for a spell on the whole party, such as a light. */
	targetId?: string
	spell: Spell
	level: number
}

export interface CastResult {
	party: PlayerCharacter[]
	messages: string[]
	/** Replaces whatever light the party already has. */
	light?: PartyLight
}

/**
 * Casts a spell: spends `spCost` x `level` and applies the effects. On the dead
 * nothing happens and nothing is spent.
 */
export const castSpell = (
	party: PlayerCharacter[],
	{ casterId, targetId, spell, level }: Cast,
	content: SpellContent,
	rand: () => number = Math.random,
): CastResult => {
	const caster = party.find((c) => c.id === casterId)
	const target = party.find((c) => c.id === targetId)
	const isLight = isLightSpell(spell, content)
	if (!caster || (!target && !isLight)) return { party, messages: [] }
	const cost = spell.spCost * level
	if (caster.sp.current < cost) {
		return { party, messages: [`${caster.name} lacks the spell points.`] }
	}
	if (target && hasStatus(target, 'dead')) {
		return { party, messages: [`${target.name} is dead.`] }
	}

	const members = new Map(party.map((c) => [c.id, c]))
	const on = target && !isLight ? ` on ${target.name}` : ''
	const messages = [`${caster.name} casts ${spell.name} (level ${level})${on}.`]
	members.set(casterId, {
		...caster,
		sp: { ...caster.sp, current: caster.sp.current - cost },
	})
	const spent = () => party.map((c) => members.get(c.id)!)
	if (isLight) {
		messages.push('A light shines around the party.')
		return { party: spent(), messages, light: lightOf(spell, level) }
	}
	for (const use of spell.effects) {
		if (!targetId || !hasType(use, 'HEALING', content)) continue
		const change = applyStatChange(members.get(targetId)!, {
			type: 'MODIFY_ATTRIBUTE',
			attribute: 'hp',
			amount: rollAmount(use, level, rand),
		})
		if (!change) continue
		members.set(targetId, change.character)
		messages.push(change.message)
	}
	return { party: spent(), messages }
}
