import type {
	CharacterClass,
	ConditionLeaf,
	Interaction,
	ItemDef,
} from '@shared/types'
import type { InventoryEntry, PlayerCharacter } from '@/types'
import { countCarried, removeFromInventory } from './inventory'
import { applyStatChange } from './stats'
import { hasStatus } from './status'

// Using a carried item ([Game 33], tools DATA-MODEL.md section 14).

type Items = Map<string, ItemDef>

/** What the player picks before a use can run. */
export interface UseChoices {
	lightUid?: string // the light to refill
	targetId?: string // who a stat change is for
}

/** A def's uses: its interactions `on: USE`. */
export const usesOf = (def: ItemDef | undefined): Interaction[] =>
	(def?.interactions ?? []).filter((i) => i.on === 'USE')

/** What an entry is drawn with: the lit sprite while it burns, if there is one. */
export const spriteOf = (
	entry: InventoryEntry,
	def: ItemDef | undefined,
): string | undefined =>
	(entry.light?.minutes ? def?.litSpriteId : undefined) ?? def?.spriteId

/** Answers a use's single check. HAS_ITEM reads the user's own pack. */
export const checkUseCondition = (
	condition: ConditionLeaf,
	user: PlayerCharacter,
): boolean | undefined => {
	switch (condition.type) {
		case 'HAS_ITEM':
			return condition.custom
				? undefined
				: countCarried(user, condition.itemId) >= condition.amount
		// These read a placement, which a carried item doesn't have (flags are
		// the placement's own, [Interactions 17]). Nor does it read the party.
		// The tools refuse a skill check on an item's use.
		case 'SKILL_CHECK':
		case 'FLAG_SET':
		case 'ENCOUNTER_BEATEN':
		case 'NPC_IN_PARTY':
			return undefined
	}
}

/** The lights in a pack that can be refilled. */
export const refillableLights = (
	user: PlayerCharacter,
	items: Items,
): InventoryEntry[] =>
	(user.inventory ?? []).filter((e) => items.get(e.itemId)?.light?.isRefillable)

/** The next thing to ask the player for, if anything. */
export const nextUseChoice = (
	use: Interaction,
	choices: UseChoices,
): 'light' | 'target' | undefined => {
	if (use.actions.some((a) => a.type === 'REFILL_LIGHT') && !choices.lightUid) {
		return 'light'
	}
	const picksOne = use.actions.some(
		(a) => a.type === 'MODIFY_ATTRIBUTE' && a.target !== 'party',
	)
	return picksOne && !choices.targetId ? 'target' : undefined
}

/**
 * The pack with one light lit for so many minutes. One from a pile is split off
 * into its own entry, so the rest stay unlit.
 */
const lightEntry = (
	user: PlayerCharacter,
	uid: string,
	minutes: number,
): PlayerCharacter => ({
	...user,
	inventory: (user.inventory ?? []).flatMap((e) => {
		if (e.uid !== uid) return [e]
		if ((e.quantity ?? 1) <= 1) return [{ ...e, light: { minutes } }]
		return [
			{ ...e, quantity: (e.quantity ?? 1) - 1 },
			{ ...e, uid: crypto.randomUUID(), quantity: 1, light: { minutes } },
		]
	}),
})

/**
 * The pack after one use of an item with `numberOfUses`: when its uses are
 * spent, one leaves the pile.
 */
const spendUse = (
	user: PlayerCharacter,
	uid: string,
	numberOfUses: number,
): PlayerCharacter => {
	const entry = user.inventory?.find((e) => e.uid === uid)
	if (!entry) return user
	const spent = (entry.usesSpent ?? 0) + 1
	const quantity = entry.quantity ?? 1
	if (spent >= numberOfUses && quantity <= 1) {
		return removeFromInventory(user, uid)
	}
	return {
		...user,
		inventory: user.inventory?.map((e) => {
			if (e.uid !== uid) return e
			if (spent < numberOfUses) return { ...e, usesSpent: spent }
			const rest = { ...e, quantity: quantity - 1 }
			delete rest.usesSpent
			return rest
		}),
	}
}

export interface UseResult {
	party: PlayerCharacter[]
	messages: string[]
	/** Whether anything happened. If not, nothing is used up. */
	used: boolean
}

/**
 * Runs a use's actions, then takes the cost from the user's pack if any of them
 * did something: a bandage on the dead or the unhurt isn't used up.
 */
export const runUse = (
	party: PlayerCharacter[],
	userId: string,
	uid: string,
	use: Interaction,
	choices: UseChoices,
	items: Items,
	classes: Map<string, CharacterClass>,
): UseResult => {
	const members = new Map(party.map((c) => [c.id, c]))
	const messages: string[] = []
	let used = false
	const user = () => members.get(userId)!
	const itemId = user().inventory?.find((e) => e.uid === uid)?.itemId
	const def = items.get(itemId ?? '')
	if (!def) return { party, messages, used }

	for (const action of use.actions) {
		switch (action.type) {
			case 'LIGHT': {
				const entry = user().inventory?.find((e) => e.uid === uid)
				if (!entry || !def.light) break
				if (entry.light) {
					messages.push(
						entry.light.minutes > 0
							? `The ${def.name} is already lit.`
							: `The ${def.name} is empty.`,
					)
					break
				}
				members.set(userId, lightEntry(user(), uid, def.light.minutes))
				messages.push(`${user().name} lights the ${def.name}.`)
				used = true
				break
			}
			case 'REFILL_LIGHT': {
				const entry = user().inventory?.find((e) => e.uid === choices.lightUid)
				const lamp = items.get(entry?.itemId ?? '')
				if (!entry || !lamp?.light?.isRefillable) break
				members.set(userId, lightEntry(user(), entry.uid, lamp.light.minutes))
				messages.push(
					`${user().name} fills the ${lamp.name}. It burns brightly.`,
				)
				used = true
				break
			}
			case 'MODIFY_ATTRIBUTE': {
				const targets =
					action.target === 'party'
						? [...members.values()]
						: [members.get(choices.targetId ?? '')]
				for (const target of targets) {
					if (!target) continue
					if (hasStatus(target, 'dead')) {
						messages.push(`${target.name} is dead.`)
						continue
					}
					const change = applyStatChange(target, action, classes)
					if (!change) {
						console.warn(`[Use] ${action.attribute} is not implemented`)
						continue
					}
					members.set(target.id, change.character)
					messages.push(change.message)
					const state = (c: PlayerCharacter) =>
						JSON.stringify([c.hp, c.sp, c.xp, c.classes, c.attributes])
					if (state(change.character) !== state(target)) used = true
				}
				break
			}
			default:
				console.warn(`[Use] ${action.type} is not something an item can do`)
		}
	}

	if (used && def.numberOfUses !== undefined) {
		members.set(userId, spendUse(user(), uid, def.numberOfUses))
	}
	return { party: party.map((c) => members.get(c.id)!), messages, used }
}
