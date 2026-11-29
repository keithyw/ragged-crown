import { ATTRIBUTE_EFFECTS } from '@/constants'
import type { PlayerCharacter } from '@/types'
import { tableModifier } from './stats'
import { hasStatus, isDown, withStatus, withoutStatus } from './status'

// Falling asleep, waking and being knocked out ([Status 3], tools
// DATA-MODEL.md section 12). Dice are passed in so the rules can be tested.

/** True when the character's awaken roll, by speed, succeeds. */
export const rollsAwake = (
	character: PlayerCharacter,
	rand: () => number = Math.random,
): boolean =>
	rand() * 100 <
	tableModifier(ATTRIBUTE_EFFECTS.speed.awaken, character.attributes.speed)

/**
 * The party caught resting: everyone living and conscious rolls, and those who
 * fail are asleep.
 */
export const fallAsleep = (
	party: PlayerCharacter[],
	rand: () => number = Math.random,
): PlayerCharacter[] =>
	party.map((c) =>
		isDown(c) || rollsAwake(c, rand)
			? c
			: { ...c, statuses: withStatus(c.statuses ?? [], 'asleep') },
	)

const wake = (c: PlayerCharacter): PlayerCharacter => ({
	...c,
	statuses: withoutStatus(c.statuses ?? [], 'asleep'),
})

/** A new round: each sleeper rolls again. `woken` lists those who made it. */
export const rollToWake = (
	party: PlayerCharacter[],
	rand: () => number = Math.random,
): { party: PlayerCharacter[]; woken: PlayerCharacter[] } => {
	const woken: PlayerCharacter[] = []
	const next = party.map((c) => {
		if (!hasStatus(c, 'asleep') || !rollsAwake(c, rand)) return c
		woken.push(c)
		return wake(c)
	})
	return { party: next, woken }
}

/** The end of an encounter: every sleeper wakes. */
export const wakeAll = (party: PlayerCharacter[]): PlayerCharacter[] =>
	party.map((c) => (hasStatus(c, 'asleep') ? wake(c) : c))

export type HitOutcome = 'hurt' | 'woke' | 'unconscious' | 'killed'

/**
 * A character struck by an attack. Any hit kills an unconscious one, even one
 * armor takes down to nothing. A hit that reaches 0 hp rolls: unconscious on a
 * success, dead otherwise. A sleeper who is still up wakes.
 */
export const takeHit = (
	character: PlayerCharacter,
	damage: number,
	rand: () => number = Math.random,
): { character: PlayerCharacter; outcome: HitOutcome } => {
	const asleep = hasStatus(character, 'asleep')
	const unconscious = hasStatus(character, 'unconscious')
	const current = unconscious ? 0 : Math.max(0, character.hp.current - damage)
	const statuses = withoutStatus(
		withoutStatus(character.statuses ?? [], 'asleep'),
		'unconscious',
	)
	const next = { ...character, hp: { ...character.hp, current }, statuses }

	if (current > 0) {
		return { character: next, outcome: asleep ? 'woke' : 'hurt' }
	}
	const outcome =
		!unconscious && rollsAwake(character, rand) ? 'unconscious' : 'killed'
	return {
		character: {
			...next,
			statuses: withStatus(
				statuses,
				outcome === 'killed' ? 'dead' : 'unconscious',
			),
		},
		outcome,
	}
}
