import type {
	CharacterClass,
	Spell,
	SpellEffect,
	SpellEffectType,
	SpellEffectUse,
} from '@shared/types'
import type { PlayerCharacter } from '@/types'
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
const isHealing = (
	use: SpellEffectUse,
	{ effects, effectTypes }: SpellContent,
): boolean =>
	effects
		.get(use.effectId)
		?.typeIds.some((id) => effectTypes.get(id)?.id === 'HEALING') ?? false

/** Only healing one character so far; other spells aren't offered. */
export const canBeCast = (spell: Spell, content: SpellContent): boolean =>
	spell.effects.every(
		(use) =>
			isHealing(use, content) &&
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
	targetId: string
	spell: Spell
	level: number
}

export interface CastResult {
	party: PlayerCharacter[]
	messages: string[]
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
	if (!caster || !target) return { party, messages: [] }
	const cost = spell.spCost * level
	if (caster.sp.current < cost) {
		return { party, messages: [`${caster.name} lacks the spell points.`] }
	}
	if (hasStatus(target, 'dead')) {
		return { party, messages: [`${target.name} is dead.`] }
	}

	const members = new Map(party.map((c) => [c.id, c]))
	const messages = [
		`${caster.name} casts ${spell.name} (level ${level}) on ${target.name}.`,
	]
	members.set(casterId, {
		...caster,
		sp: { ...caster.sp, current: caster.sp.current - cost },
	})
	for (const use of spell.effects) {
		if (!isHealing(use, content)) continue
		const change = applyStatChange(members.get(targetId)!, {
			type: 'MODIFY_ATTRIBUTE',
			attribute: 'hp',
			amount: rollAmount(use, level, rand),
		})
		if (!change) continue
		members.set(targetId, change.character)
		messages.push(change.message)
	}
	return { party: party.map((c) => members.get(c.id)!), messages }
}
