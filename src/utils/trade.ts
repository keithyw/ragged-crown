import type {
	CarriedDef,
	Currency,
	DifficultyConfig,
	ItemDef,
	LootDoc,
	MerchantType,
	Qualifiers,
} from '@shared/types'
import { CURRENCIES, CURRENCY_VALUES } from '@/constants'
import type { InventoryEntry, PlayerCharacter, StockLine } from '@/types'
import { addCurrency } from './currency'
import { between } from './loot'
import { completeQualifiers } from './qualifiers'

// Buying and selling with a placed merchant (tools DATA-MODEL.md 24, [Merchants
// 6]). Everything here is pure; `TradeEngine` applies the results to the stores.

type Rand = () => number

/** One amount of one currency. */
export interface Price {
	currency: Currency
	amount: number
}

/** What a def needs for trading: its value, and whether it can be sold. */
export type TradeDef = Pick<CarriedDef, 'value' | 'isQuestItem'> &
	Pick<ItemDef, 'isCurrency' | 'ammoType'> & {
		kind?: string
		isMissile?: boolean
	}

export const bronzeOf = (price: Price): number =>
	CURRENCY_VALUES[price.currency] * price.amount

/**
 * What one of a def costs, or pays when sold: its `value` with the placement's
 * price adjustment (one percentage for sales and purchases alike, DATA-MODEL.md
 * 24.1), rounded, never below 1. Undefined for a def with no value.
 */
export const unitPrice = (
	def: Pick<CarriedDef, 'value'>,
	adjustment = 0,
): Price | undefined => {
	if (!def.value) return undefined
	return {
		currency: def.value.currency,
		amount: Math.max(1, Math.round(def.value.amount * (1 + adjustment / 100))),
	}
}

/** Everything a character holds, in bronze. */
export const wealth = (character: PlayerCharacter): number =>
	CURRENCIES.reduce(
		(sum, c) => sum + (character.currency?.[c] ?? 0) * CURRENCY_VALUES[c],
		0,
	)

/**
 * The character after paying a price, or null if they can't. The merchant
 * converts: the price's own coins go first, then the other coins from the
 * highest that fits (500 silver pays 3 gold with 30 silver). Anything left over
 * is paid with the smallest coin that covers it, and the change comes back in
 * the price's currency. A remainder smaller than one coin of that currency is
 * lost, which is why goods are meant to share their currency.
 */
export const pay = (
	character: PlayerCharacter,
	price: Price,
): PlayerCharacter | null => {
	const total = bronzeOf(price)
	if (wealth(character) < total) return null
	const coins: Partial<Record<Currency, number>> = { ...character.currency }
	let need = total
	const take = (c: Currency, n: number) => {
		coins[c] = (coins[c] ?? 0) - n
		need -= n * CURRENCY_VALUES[c]
	}

	take(price.currency, Math.min(coins[price.currency] ?? 0, price.amount))
	const highestFirst = [...CURRENCIES]
		.filter((c) => c !== price.currency)
		.sort((a, b) => CURRENCY_VALUES[b] - CURRENCY_VALUES[a])
	for (const c of highestFirst) {
		const v = CURRENCY_VALUES[c]
		if (v > need) continue
		take(c, Math.min(coins[c] ?? 0, Math.floor(need / v)))
	}
	// Short of whole coins: the smallest one left covers it, and change returns.
	while (need > 0) {
		const smallest = CURRENCIES.find((c) => (coins[c] ?? 0) > 0)
		if (!smallest) return null
		take(smallest, 1)
	}

	const paid: PlayerCharacter = { ...character, currency: coins }
	const change = Math.floor(-need / CURRENCY_VALUES[price.currency])
	return change > 0 ? addCurrency(paid, price.currency, change) : paid
}

/**
 * Whether a merchant of this type deals in a def: a trader in anything, a
 * specialist only in its own goods (tools DATA-MODEL.md 24.1). A copy of the
 * tools' `merchantStockProblem` (`lib/constants/merchants.ts`): the shared
 * files are types-only. Keep them in step.
 */
export const dealsIn = (
	type: MerchantType,
	def: { kind: string; isMissile?: boolean; ammoType?: string },
): boolean => {
	switch (type) {
		case 'trader':
			return ['item', 'weapon', 'armor'].includes(def.kind)
		case 'blacksmith':
			return def.kind === 'weapon' && !def.isMissile
		case 'bowyer':
			return (
				(def.kind === 'weapon' && !!def.isMissile) ||
				(def.kind === 'item' && !!def.ammoType)
			)
		case 'armorer':
			return def.kind === 'armor'
		default:
			return false
	}
}

/** Unequipped, non-quest items with a value: what a merchant will buy. */
export const sellableEntries = (
	character: PlayerCharacter,
	defs: Map<string, TradeDef>,
	// A specialist only buys its own kind of goods; absent = anything.
	buyer?: MerchantType,
): InventoryEntry[] => {
	const equipped = new Set(Object.values(character.equipment ?? {}))
	return (character.inventory ?? []).filter((e) => {
		const def = defs.get(e.itemId)
		return (
			def !== undefined &&
			!equipped.has(e.uid) &&
			!def.isQuestItem &&
			!def.isCurrency &&
			// An empty quiver has nothing to sell.
			e.quantity !== 0 &&
			def.value !== undefined &&
			(!buyer ||
				dealsIn(buyer, {
					kind: def.kind ?? '',
					isMissile: def.isMissile,
					ammoType: def.ammoType,
				}))
		)
	})
}

/** What a merchant's stock holds, in lines: every entry of the pool appears. */
export const rollStock = (
	poolId: string,
	isFixed: boolean,
	ctx: {
		tables: Map<string, LootDoc>
		items: Map<string, ItemDef>
		config: DifficultyConfig | undefined
		rand?: Rand
	},
): StockLine[] => {
	const rand = ctx.rand ?? Math.random
	const lines: StockLine[] = []
	const walk = (id: string, depth: number) => {
		const pool = ctx.tables.get(id)
		if (pool?.kind !== 'pool' || depth > 10) {
			console.warn(`[Trade] no pool with _id ${id}`)
			return
		}
		for (const entry of pool.entries) {
			if (entry.poolId) {
				walk(entry.poolId, depth + 1)
				continue
			}
			const def = entry.itemId ? ctx.items.get(entry.itemId) : undefined
			if (!entry.itemId || !def) {
				console.warn(`[Trade] no item with _id ${entry.itemId}`)
				continue
			}
			// A fixed stock offers the set quantity, the top of its range.
			let quantity = entry.amount
				? isFixed
					? entry.amount.max
					: between(entry.amount, rand)
				: 1
			if (def.maxQuantity !== undefined) {
				quantity = Math.min(quantity, def.maxQuantity)
			}
			const qualifiers: Qualifiers | undefined = completeQualifiers(
				def,
				entry.qualifiers,
				ctx.config,
				rand,
			)
			lines.push({
				uid: crypto.randomUUID(),
				itemId: entry.itemId,
				quantity,
				...(qualifiers && { qualifiers }),
			})
		}
	}
	walk(poolId, 0)
	return lines
}
