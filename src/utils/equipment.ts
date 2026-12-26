import type { Qualifiers, RandomRoll } from '@shared/types'
import { ATTRIBUTE_EFFECTS } from '@/constants'
import type { AmmoType, WeaponType } from '@shared/types'
import { sameQualifiers } from './qualifiers'
import { tableModifier } from './stats'
import type {
	Equipment,
	EquipmentSlot,
	InventoryEntry,
	PlayerCharacter,
} from '@/types'

/**
 * The part of a def the equip rules read. The store types every item as an
 * ItemDef; weapons and armor are told apart by `kind` and carry `type` and
 * `isTwoHanded`.
 */
type EquipInfo = {
	kind: string
	type?: string
	isTwoHanded?: boolean
	/** An item that is a light is held like a one-handed weapon ([Game 36]). */
	light?: object
	maxQuantity?: number
	/** An item that is ammo (a quiver), held in the one ammo slot. */
	ammoType?: AmmoType
}
type EquipLookup = Map<string, EquipInfo>

export type EquipResult = { character: PlayerCharacter } | { problem: string }

const RING_SLOTS = [
	'ring1',
	'ring2',
	'ring3',
	'ring4',
	'ring5',
	'ring6',
	'ring7',
	'ring8',
	'ring9',
	'ring10',
] as const satisfies readonly EquipmentSlot[]
const EARRING_SLOTS = [
	'earring1',
	'earring2',
] as const satisfies readonly EquipmentSlot[]
const HAND_SLOTS = [
	'hand1',
	'hand2',
] as const satisfies readonly EquipmentSlot[]
export type HandSlot = (typeof HAND_SLOTS)[number]

/**
 * The slots an armor type can go in, in the order they are tried. Every type
 * has one slot of its own name, except rings and earrings.
 */
const slotsFor = (type: string): readonly EquipmentSlot[] => {
	if (type === 'ring') return RING_SLOTS
	if (type === 'earring') return EARRING_SLOTS
	return [type as EquipmentSlot]
}

/** The slot an entry is equipped in, if any. */
export const slotOf = (
	character: PlayerCharacter,
	uid: string,
): EquipmentSlot | undefined =>
	(Object.keys(character.equipment ?? {}) as EquipmentSlot[]).find(
		(slot) => character.equipment?.[slot] === uid,
	)

const without = (equipment: Equipment, slots: EquipmentSlot[]): Equipment => {
	const next = { ...equipment }
	for (const slot of slots) delete next[slot]
	return next
}

/** Weapons in the hands, first in the inventory array first. */
const heldWeapons = (
	character: PlayerCharacter,
	equipment: Equipment,
	defs: EquipLookup,
) => {
	const inventory = character.inventory ?? []
	return HAND_SLOTS.flatMap((slot) => {
		const uid = equipment[slot]
		const index = inventory.findIndex((e) => e.uid === uid)
		const def = index === -1 ? undefined : defs.get(inventory[index].itemId)
		return def ? [{ slot, index, twoHanded: !!def.isTwoHanded }] : []
	}).sort((a, b) => a.index - b.index)
}

/**
 * A shield takes a hand ([Inventory 41]): a two-handed weapon goes, and with
 * two one-handed weapons held the first in the inventory array goes (no
 * primary hand, [Inventory 40]).
 */
const fitShield = (
	character: PlayerCharacter,
	equipment: Equipment,
	defs: EquipLookup,
): Equipment => {
	const held = heldWeapons(character, equipment, defs)
	const oneHanded = held.filter((w) => !w.twoHanded)
	const gone = [
		...held.filter((w) => w.twoHanded),
		...oneHanded.slice(0, Math.max(0, oneHanded.length - 1)),
	]
	return without(
		equipment,
		gone.map((w) => w.slot),
	)
}

/** The ammo a missile weapon shoots, by weapon type (DATA-MODEL.md 28). */
const AMMO_FOR: Partial<Record<string, AmmoType>> = {
	bow: 'arrow',
	crossbow: 'bolt',
	sling: 'stone',
}

/** A weapon and ammo that don't match are never both equipped: newest wins. */
const unequipWrongAmmo = (
	character: PlayerCharacter,
	equipment: Equipment,
	weaponType: string | undefined,
	defs: EquipLookup,
): Equipment => {
	const wanted = AMMO_FOR[weaponType ?? '']
	const entry = character.inventory?.find((e) => e.uid === equipment.ammo)
	const loaded = entry && defs.get(entry.itemId)?.ammoType
	return wanted && loaded && loaded !== wanted
		? without(equipment, ['ammo'])
		: equipment
}

/** Puts ammo in its slot, and takes a weapon that can't shoot it out of hand. */
const equipAmmo = (
	character: PlayerCharacter,
	uid: string,
	ammoType: AmmoType,
	defs: EquipLookup,
): PlayerCharacter => {
	const equipment = character.equipment ?? {}
	const wrong = HAND_SLOTS.filter((slot) => {
		const entry = character.inventory?.find((e) => e.uid === equipment[slot])
		const wanted = AMMO_FOR[(entry && defs.get(entry.itemId)?.type) ?? '']
		return wanted !== undefined && wanted !== ammoType
	})
	return {
		...character,
		equipment: { ...without(equipment, wrong), ammo: uid },
	}
}

/**
 * Every check before a piece is equipped, in one place so more can join them
 * (a priest and sharp weapons, a mage and swords: class and race, later).
 * Returns why not, or undefined when it can be equipped.
 */
const equipProblem = (
	character: PlayerCharacter,
	entry: InventoryEntry | undefined,
	defs: EquipLookup,
): string | undefined => {
	if (!entry) return 'That is not in this inventory.'
	const def = defs.get(entry.itemId)
	if (
		def?.kind !== 'weapon' &&
		def?.kind !== 'armor' &&
		!def?.light &&
		!def?.ammoType
	) {
		return 'Only weapons, armor, lights and ammo can be equipped.'
	}
	if (slotOf(character, entry.uid)) return 'That is already equipped.'
	if (def.type === 'brooch' && !character.equipment?.cloak) {
		return 'A brooch needs a cloak worn.'
	}
	return undefined
}

/**
 * Puts an unlit light that has just left a hand back into a pile it matches
 * ([Game 36]). A lit or empty one keeps to itself.
 */
const stowLights = (
	before: PlayerCharacter,
	after: PlayerCharacter,
	defs: EquipLookup,
): PlayerCharacter => {
	let next = after
	for (const uid of Object.values(before.equipment ?? {})) {
		const inventory = next.inventory ?? []
		const loose = inventory.find((e) => e.uid === uid)
		if (!loose || slotOf(next, uid) || loose.light) continue
		const def = defs.get(loose.itemId)
		const max = def?.maxQuantity
		if (!def?.light || max === undefined) continue
		const count = loose.quantity ?? 1
		const pile = inventory.find(
			(e) =>
				e.uid !== uid &&
				e.itemId === loose.itemId &&
				!e.light &&
				!slotOf(next, e.uid) &&
				sameQualifiers(e.qualifiers, loose.qualifiers) &&
				(e.quantity ?? 1) + count <= max,
		)
		if (!pile) continue
		next = {
			...next,
			inventory: inventory.flatMap((e) => {
				if (e.uid === uid) return []
				if (e.uid !== pile.uid) return [e]
				return [{ ...e, quantity: (e.quantity ?? 1) + count }]
			}),
		}
	}
	return next
}

/**
 * Equips a weapon or armor piece ([Inventory 40], [Inventory 41]). The piece
 * stays in the inventory; only the mark is set.
 *
 * - A taken armor slot swaps: the old piece is unequipped. A ring or earring
 *   goes in the first free slot, or replaces the first one when all are taken.
 * - A brooch needs a cloak worn.
 * - Ammo goes in the one ammo slot and takes no hand. It and a missile weapon
 *   that can't shoot it are never both equipped ([Inventory 54]).
 * - Hands: a two-handed weapon alone, or two one-handed weapons, or one weapon
 *   and a shield. A one-handed weapon goes in a free hand; with both full, the
 *   first equipped weapon in the inventory array is unequipped.
 * - A light takes a hand like a one-handed weapon. One from a pile is split off
 *   and held, so the rest stay stowed. An unlit one that is displaced goes back.
 */
export const equip = (
	character: PlayerCharacter,
	uid: string,
	defs: EquipLookup,
): EquipResult => {
	const result = place(character, uid, defs)
	if ('problem' in result) return result
	return { character: stowLights(character, result.character, defs) }
}

/** The equip rules themselves: where the piece goes and what makes way. */
const place = (
	character: PlayerCharacter,
	uid: string,
	defs: EquipLookup,
): EquipResult => {
	const entry = (character.inventory ?? []).find((e) => e.uid === uid)
	const problem = equipProblem(character, entry, defs)
	if (problem || !entry) return { problem: problem ?? '' }
	const def = defs.get(entry.itemId)!
	let equipment = character.equipment ?? {}

	if (def.ammoType) {
		return { character: equipAmmo(character, uid, def.ammoType, defs) }
	}

	if (def.kind === 'armor') {
		const slots = slotsFor(def.type ?? '')
		const slot = slots.find((s) => !equipment[s]) ?? slots[0]
		const placed = { ...equipment, [slot]: uid }
		// A shield costs a hand: a two-handed weapon goes, and so does the first
		// of two one-handed ones.
		const next =
			def.type === 'shield' ? fitShield(character, placed, defs) : placed
		return { character: { ...character, equipment: next } }
	}

	// One light is held, not the pile it came from.
	if (def.light && (entry.quantity ?? 1) > 1) {
		const one = { ...entry, uid: crypto.randomUUID(), quantity: 1 }
		const inventory = (character.inventory ?? []).flatMap((e) =>
			// The held one takes the pile's place, so a cursor stays on it.
			e.uid === uid ? [one, { ...e, quantity: entry.quantity! - 1 }] : [e],
		)
		return place({ ...character, inventory }, one.uid, defs)
	}

	equipment = unequipWrongAmmo(character, equipment, def.type, defs)

	// A weapon or a light. Two-handed clears both hands and the shield; otherwise it takes
	// a free hand after the hands are made to fit.
	if (def.isTwoHanded) {
		const cleared = without(equipment, [...HAND_SLOTS, 'shield'])
		return {
			character: { ...character, equipment: { ...cleared, hand1: uid } },
		}
	}
	let next = without(
		equipment,
		heldWeapons(character, equipment, defs)
			.filter((w) => w.twoHanded)
			.map((w) => w.slot),
	)
	const room = next.shield ? 1 : 2
	const held = heldWeapons(character, next, defs)
	const gone = held.slice(0, Math.max(0, held.length - room + 1))
	next = without(
		next,
		gone.map((w) => w.slot),
	)
	const slot = HAND_SLOTS.find((s) => !next[s]) ?? 'hand1'
	return {
		character: { ...character, equipment: { ...next, [slot]: uid } },
	}
}

/**
 * Takes a piece off: only the mark goes, the entry stays in the inventory
 * (an unlit light rejoins its pile). Taking the cloak off takes the brooch off
 * too.
 */
export const unequip = (
	character: PlayerCharacter,
	uid: string,
	defs: EquipLookup,
): PlayerCharacter => {
	const slot = slotOf(character, uid)
	if (!slot) return character
	const slots: EquipmentSlot[] = slot === 'cloak' ? ['cloak', 'brooch'] : [slot]
	const bare = {
		...character,
		equipment: without(character.equipment ?? {}, slots),
	}
	return stowLights(character, bare, defs)
}

/**
 * A character's defense rating ([Inventory 43]): the sum of the `defenseValue`
 * of every armor piece equipped, plus what their dexterity adds or takes away
 * ([Attributes 1]). Computed, never stored, and quality doesn't change it.
 * Combat reads it too ([Combat 16]).
 */
export const defenseRating = (
	character: PlayerCharacter,
	defs: Map<string, { kind: string; defenseValue?: number }>,
): number => {
	const inventory = character.inventory ?? []
	const armor = Object.values(character.equipment ?? {}).reduce((sum, uid) => {
		const entry = inventory.find((e) => e.uid === uid)
		const def = entry && defs.get(entry.itemId)
		return def?.kind === 'armor' ? sum + (def.defenseValue ?? 0) : sum
	}, 0)
	return (
		armor +
		tableModifier(
			ATTRIBUTE_EFFECTS.dexterity.defense,
			character.attributes.dexterity,
		)
	)
}

/** What a party attack reads of the weapon: dice, name and qualifiers. */
export type AttackWeapon = {
	slot: HandSlot
	name: string
	/** Which skills cover it ([Combat 43]). */
	type?: WeaponType
	damage: RandomRoll
	qualifiers?: Qualifiers
	/** The ammo it shoots ([Combat 38]); absent = not a shooting weapon. */
	ammo?: AmmoType
	range?: number
	isThrown?: boolean
}

/**
 * Every weapon a character holds, `hand1` first ([Combat 27]). Two means dual
 * wielding: one attack per weapon ([Combat 20]). Empty when the hands are (bare
 * hands).
 */
export const equippedWeapons = (
	character: PlayerCharacter,
	defs: Map<
		string,
		{
			kind: string
			name: string
			damage?: RandomRoll
			type?: string
			range?: number
			isThrown?: boolean
			ammoType?: AmmoType
		}
	>,
): AttackWeapon[] =>
	HAND_SLOTS.flatMap((slot) => {
		const uid = character.equipment?.[slot]
		const entry = (character.inventory ?? []).find((e) => e.uid === uid)
		const def = entry && defs.get(entry.itemId)
		return def?.kind === 'weapon' && def.damage
			? [
					{
						slot,
						name: def.name,
						type: def.type as WeaponType | undefined,
						damage: def.damage,
						qualifiers: entry?.qualifiers,
						ammo: AMMO_FOR[def.type ?? ''],
						range: def.range,
						isThrown: def.isThrown,
					},
				]
			: []
	})

/**
 * The weapon in one hand, or the first one held when no slot is named
 * ([Combat 3]). Undefined when there is none (the caller falls back to bare
 * hands).
 */
export const equippedWeapon = (
	character: PlayerCharacter,
	defs: Parameters<typeof equippedWeapons>[1],
	slot?: HandSlot,
): AttackWeapon | undefined => {
	const weapons = equippedWeapons(character, defs)
	return slot ? weapons.find((w) => w.slot === slot) : weapons[0]
}

/** The equipped quiver or pouch, if it holds this ammo. It may be empty. */
export const loadedAmmo = (
	character: PlayerCharacter,
	defs: Map<string, { ammoType?: AmmoType }>,
	ammoType: AmmoType,
): InventoryEntry | undefined => {
	const entry = character.inventory?.find(
		(e) => e.uid === character.equipment?.ammo,
	)
	return entry && defs.get(entry.itemId)?.ammoType === ammoType
		? entry
		: undefined
}

/**
 * Clears marks whose entry has left the inventory (dropped, traded, handed
 * in), and a brooch left without its cloak.
 */
export const pruneEquipment = (character: PlayerCharacter): PlayerCharacter => {
	const equipment = character.equipment
	if (!equipment) return character
	const uids = new Set((character.inventory ?? []).map((e) => e.uid))
	const gone = (Object.keys(equipment) as EquipmentSlot[]).filter(
		(slot) => !uids.has(equipment[slot]!),
	)
	let next = without(equipment, gone)
	if (!next.cloak) next = without(next, ['brooch'])
	return { ...character, equipment: next }
}
