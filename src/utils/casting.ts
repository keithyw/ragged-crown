import type {
	CharacterClass,
	Spell,
	SpellEffect,
	SpellEffectType,
	SpellEffectUse,
} from '@shared/types'
import type { PartyBuff, PartyLight, PlayerCharacter } from '@/types'
import { casterLevel } from './character'
import { wakeAll } from './awaken'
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
	type: 'HEALING' | 'LIGHT' | 'BONUS_DAMAGE' | 'BONUS_TO_HIT' | 'AWAKEN',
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

/** A timed damage or to-hit bonus for the whole party ([Spells 9]). */
export const isBuffSpell = (spell: Spell, content: SpellContent): boolean =>
	castMinutes(spell, 1) > 0 &&
	spell.effects.every(
		(use) =>
			hasType(use, 'BONUS_DAMAGE', content) ||
			hasType(use, 'BONUS_TO_HIT', content),
	)

/** Wakes the party's sleepers ([Spells 7]). */
const isAwakenSpell = (spell: Spell, content: SpellContent): boolean =>
	spell.effects.every((use) => hasType(use, 'AWAKEN', content))

/** Cast on the party, so no target is asked for. */
export const isPartySpell = (spell: Spell, content: SpellContent): boolean =>
	isLightSpell(spell, content) ||
	isBuffSpell(spell, content) ||
	isAwakenSpell(spell, content)

/** Light, buffs, awaken and healing one character; other spells aren't offered yet. */
export const canBeCast = (spell: Spell, content: SpellContent): boolean =>
	isPartySpell(spell, content) ||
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

/** The amount of a `SpellAmount` at this level (tools DATA-MODEL.md 23). */
const rollAmount = (
	{ amount }: SpellEffectUse,
	level: number,
	rand: () => number,
): number => {
	if (!amount) return 0
	let roll = 0
	for (let i = 0; i < (amount.base?.count ?? 0); i++) {
		roll += Math.floor(rand() * amount.base!.die) + 1
	}
	const steps = amount.everyLevels ? Math.ceil(level / amount.everyLevels) : 0
	const total =
		roll + (amount.bonus ?? 0) + (amount.perLevel ?? 0) * level + steps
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
	/** Replaces whatever buff the party already has. */
	buff?: PartyBuff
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
	const onParty = isPartySpell(spell, content)
	if (!caster || (!target && !onParty)) return { party, messages: [] }
	const cost = spell.spCost * level
	if (caster.sp.current < cost) {
		return { party, messages: [`${caster.name} lacks the spell points.`] }
	}
	if (target && hasStatus(target, 'dead')) {
		return { party, messages: [`${target.name} is dead.`] }
	}

	const members = new Map(party.map((c) => [c.id, c]))
	const on = target && !onParty ? ` on ${target.name}` : ''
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
	if (isBuffSpell(spell, content)) {
		const total = (type: 'BONUS_DAMAGE' | 'BONUS_TO_HIT') =>
			spell.effects
				.filter((use) => hasType(use, type, content))
				.reduce((sum, use) => sum + rollAmount(use, level, rand), 0)
		const buff = {
			spellId: spell.id,
			name: spell.name,
			damage: total('BONUS_DAMAGE'),
			toHit: total('BONUS_TO_HIT'),
			minutes: castMinutes(spell, level),
		}
		messages.push(
			`The party gains +${buff.toHit} to hit and +${buff.damage} damage.`,
		)
		return { party: spent(), messages, buff }
	}
	if (isAwakenSpell(spell, content)) {
		const before = spent()
		const sleepers = before.filter((c) => hasStatus(c, 'asleep'))
		// Any level wakes a natural sleeper; magic sleep isn't designed.
		messages.push(
			...(sleepers.length
				? sleepers.map((c) => `${c.name} wakes up!`)
				: ['Nobody is asleep.']),
		)
		return { party: wakeAll(before), messages }
	}
	for (const use of spell.effects) {
		if (!targetId || !hasType(use, 'HEALING', content)) continue
		const change = applyStatChange(
			members.get(targetId)!,
			{
				type: 'MODIFY_ATTRIBUTE',
				attribute: 'hp',
				amount: rollAmount(use, level, rand),
			},
			// Only constitution needs the class definitions.
			new Map(),
		)
		if (!change) continue
		members.set(targetId, change.character)
		messages.push(change.message)
	}
	return { party: spent(), messages }
}
