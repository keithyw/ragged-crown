import type { CarriedDef, ItemDef, Qualifiers } from '@shared/types'
import type {
	InventoryEntry,
	PlayerCharacter,
	PoolItem,
	ThrownWeapon,
} from '@/types'
import { addCurrency, currencyOf } from './currency'
import { pruneEquipment } from './equipment'
import { sameQualifiers } from './qualifiers'

const isEquipped = (character: PlayerCharacter, uid: string): boolean =>
	Object.values(character.equipment ?? {}).includes(uid)

/** Pounds a character can carry per point of strength ([Game 17]; may be raised). */
export const CARRY_PER_STRENGTH = 20

type CarriedInfo = Pick<CarriedDef, 'weight' | 'maxQuantity'> & {
	light?: object
}
type CarriedLookup = Map<string, CarriedInfo>

export const carryLimit = (character: PlayerCharacter): number =>
	character.attributes.strength * CARRY_PER_STRENGTH

/** How many of an item a character carries, across all their piles. */
export const countCarried = (
	character: PlayerCharacter,
	itemId: string,
): number =>
	(character.inventory ?? [])
		.filter((e) => e.itemId === itemId)
		.reduce((sum, e) => sum + (e.quantity ?? 1), 0)

/** The weight of everything a character carries. A missing def weighs nothing. */
export const encumbrance = (
	character: PlayerCharacter,
	defs: CarriedLookup,
): number =>
	(character.inventory ?? []).reduce(
		(sum, e) => sum + (defs.get(e.itemId)?.weight ?? 0) * (e.quantity ?? 1),
		0,
	)

/**
 * The weight check: does `quantity` of this def fit on top of what the
 * character already carries? A utility so modifiers can join it later.
 */
export const fitsInInventory = (
	character: PlayerCharacter,
	def: CarriedInfo,
	quantity: number,
	defs: CarriedLookup,
): boolean =>
	encumbrance(character, defs) + def.weight * quantity <= carryLimit(character)

/**
 * Adds items to a character's inventory. Only a def with a `maxQuantity`
 * stacks: it tops up existing piles of the same def and qualifiers, then
 * starts new ones. A lit or part-used entry is never topped up, so the new ones
 * don't take on its state. Any other def gets one entry per item (DATA-MODEL 7).
 * `qualifiers` are the instance's, already rolled ([Game 24]).
 */
export const addToInventory = (
	character: PlayerCharacter,
	itemId: string,
	def: CarriedInfo,
	quantity: number,
	qualifiers?: Qualifiers,
): PlayerCharacter => {
	const max = def.maxQuantity
	const inventory: InventoryEntry[] = (character.inventory ?? []).map((e) => ({
		...e,
	}))
	let remaining = quantity

	if (max === undefined) {
		for (; remaining > 0; remaining--) {
			inventory.push({
				uid: crypto.randomUUID(),
				itemId,
				...(qualifiers && { qualifiers }),
			})
		}
	} else {
		for (const entry of inventory) {
			if (remaining === 0) break
			if (entry.itemId !== itemId) continue
			if (entry.light || entry.usesSpent) continue
			// Nor is a light held in a hand: it stays a single one ([Game 36]).
			if (def.light && isEquipped(character, entry.uid)) continue
			if (!sameQualifiers(entry.qualifiers, qualifiers)) continue
			const room = max - (entry.quantity ?? 1)
			const added = Math.min(room, remaining)
			if (added > 0) {
				entry.quantity = (entry.quantity ?? 1) + added
				remaining -= added
			}
		}
		while (remaining > 0) {
			const pile = Math.min(max, remaining)
			inventory.push({
				uid: crypto.randomUUID(),
				itemId,
				quantity: pile,
				...(qualifiers && { qualifiers }),
			})
			remaining -= pile
		}
	}
	return { ...character, inventory }
}

/**
 * A character receiving items from the map or a give. Coins go to their
 * currency, with no weight check ([Currency 9]); anything else goes to the
 * inventory if it fits. Null = too heavy.
 */
export const receiveItem = (
	character: PlayerCharacter,
	itemId: string,
	def: CarriedInfo & Pick<ItemDef, 'id' | 'isCurrency'>,
	quantity: number,
	defs: CarriedLookup,
	qualifiers?: Qualifiers,
): PlayerCharacter | null => {
	const currency = currencyOf(def)
	if (currency) return addCurrency(character, currency, quantity)
	if (!fitsInInventory(character, def, quantity, defs)) return null
	return addToInventory(character, itemId, def, quantity, qualifiers)
}

/** The character without one inventory entry (a trade or a drop), and its equipped mark. */
export const removeFromInventory = (
	character: PlayerCharacter,
	uid: string,
): PlayerCharacter =>
	pruneEquipment({
		...character,
		inventory: (character.inventory ?? []).filter((e) => e.uid !== uid),
	})

/**
 * One thrown weapon gone from the pile in this hand ([Combat 39]). The last one
 * takes the entry and its equipped mark with it.
 */
export const throwOne = (
	character: PlayerCharacter,
	slot: ThrownWeapon['slot'],
): { character: PlayerCharacter; thrown: ThrownWeapon } | null => {
	const inventory = character.inventory ?? []
	const entry = inventory.find((e) => e.uid === character.equipment?.[slot])
	if (!entry) return null
	const left = (entry.quantity ?? 1) - 1
	return {
		character:
			left > 0
				? {
						...character,
						inventory: inventory.map((e) =>
							e === entry ? { ...e, quantity: left } : e,
						),
					}
				: removeFromInventory(character, entry.uid),
		thrown: {
			actorId: character.id,
			uid: entry.uid,
			itemId: entry.itemId,
			...(entry.qualifiers && { qualifiers: entry.qualifiers }),
			piles: entry.quantity !== undefined,
			slot,
		},
	}
}

/**
 * A thrown weapon picked up again. It rejoins its pile; a pile that was used up
 * comes back as it was, in the hand if that is still empty. No weight check: it
 * was carried before the fight.
 */
export const recoverThrown = (
	character: PlayerCharacter,
	{ uid, itemId, qualifiers, piles, slot }: ThrownWeapon,
): PlayerCharacter => {
	const inventory = character.inventory ?? []
	if (inventory.some((e) => e.uid === uid)) {
		return {
			...character,
			inventory: inventory.map((e) =>
				e.uid === uid ? { ...e, quantity: (e.quantity ?? 1) + 1 } : e,
			),
		}
	}
	const entry: InventoryEntry = {
		uid,
		itemId,
		...(piles && { quantity: 1 }),
		...(qualifiers && { qualifiers }),
	}
	return {
		...character,
		inventory: [...inventory, entry],
		equipment: character.equipment?.[slot]
			? character.equipment
			: { ...character.equipment, [slot]: uid },
	}
}

/**
 * Takes up to `quantity` of a def out of a character's piles, in order, and
 * says how many it found (a TAKE_ITEM, [Inventory 26]). A pile that runs out
 * is removed; one that doesn't keeps the rest.
 */
export const takeFromInventory = (
	character: PlayerCharacter,
	itemId: string,
	quantity: number,
): { character: PlayerCharacter; taken: number } => {
	let remaining = quantity
	const inventory: InventoryEntry[] = []
	for (const entry of character.inventory ?? []) {
		// An empty quiver holds nothing to take, and stays.
		if (entry.itemId !== itemId || remaining === 0 || entry.quantity === 0) {
			inventory.push(entry)
			continue
		}
		const have = entry.quantity ?? 1
		const take = Math.min(have, remaining)
		remaining -= take
		if (take < have) inventory.push({ ...entry, quantity: have - take })
	}
	return {
		character: pruneEquipment({ ...character, inventory }),
		taken: quantity - remaining,
	}
}

/**
 * The items a set of GIVE_ITEM actions hands out, one line per def with the
 * quantities added up, in the order first listed. A def that isn't loaded is
 * left out.
 */
export const buildPool = (
	gives: PoolItem[],
	defs: Map<string, unknown>,
): PoolItem[] => {
	const pool: PoolItem[] = []
	for (const give of gives) {
		if (!defs.has(give.itemId)) {
			console.warn(`[Interaction] GIVE_ITEM: no item with _id ${give.itemId}`)
			continue
		}
		const line = pool.find(
			(p) =>
				p.itemId === give.itemId &&
				sameQualifiers(p.qualifiers, give.qualifiers),
		)
		if (line) line.quantity += give.quantity
		else pool.push({ ...give })
	}
	return pool
}
