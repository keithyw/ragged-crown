import type {
	DifficultyConfig,
	ItemDef,
	LootDoc,
	LootTable,
	Range,
} from '@shared/types'
import { CURRENCIES } from '@/constants'
import type { PoolItem } from '@/types'
import { buildPool } from './inventory'
import { completeQualifiers } from './qualifiers'

type Rand = () => number

/** What a roll reads: the pools and tables by `_id`, and the item defs. */
export interface LootContext {
	tables: Map<string, LootDoc>
	items: Map<string, ItemDef>
	config: DifficultyConfig | undefined
	rand?: Rand
}

// Pools can list pools; the tools refuse a loop, and this is a safety net.
const MAX_POOL_DEPTH = 10

export const between = (r: Range, rand: Rand) =>
	r.min + Math.floor(rand() * (r.max - r.min + 1))

// A whole-number percentage; absent = always.
const passes = (chance: number | undefined, rand: Rand) =>
	chance === undefined || rand() * 100 < chance

const rollDice = (count: number, die: number, rand: Rand) => {
	let n = 0
	for (let i = 0; i < count; i++) n += Math.floor(rand() * die) + 1
	return n
}

/**
 * One pick from a pool by weight, following pools into pools (DATA-MODEL.md
 * 10). Missing pools and items are skipped with a warning.
 */
const pickFrom = (
	poolId: string,
	ctx: LootContext,
	rand: Rand,
	depth = 0,
): PoolItem | undefined => {
	const pool = ctx.tables.get(poolId)
	if (pool?.kind !== 'pool' || depth > MAX_POOL_DEPTH) {
		console.warn(`[Loot] no pool with _id ${poolId}`)
		return undefined
	}
	const total = pool.entries.reduce((sum, e) => sum + e.weight, 0)
	let roll = rand() * total
	const entry = pool.entries.find((e) => (roll -= e.weight) < 0)
	if (!entry) return undefined
	if (entry.poolId) return pickFrom(entry.poolId, ctx, rand, depth + 1)
	if (!entry.itemId) return undefined
	const def = ctx.items.get(entry.itemId)
	if (!def) {
		console.warn(`[Loot] no item with _id ${entry.itemId}`)
		return undefined
	}
	// A set qualifier is kept; a missing one is rolled from the zone.
	const qualifiers = completeQualifiers(def, entry.qualifiers, ctx.config, rand)
	return {
		itemId: entry.itemId,
		quantity: entry.amount ? between(entry.amount, rand) : 1,
		...(qualifiers && { qualifiers }),
	}
}

/**
 * Rolls a loot table into give menu lines (DATA-MODEL.md 10): each coin's
 * chance and dice, as the currency item of that coin; each draw's chance and
 * a count between its min and max, one pick per count. Lines of the same item
 * and qualifiers are merged. A table that rolls nothing gives an empty list.
 */
export const rollLootTable = (
	tableId: string,
	ctx: LootContext,
): PoolItem[] => {
	const rand = ctx.rand ?? Math.random
	const table = ctx.tables.get(tableId)
	if (table?.kind !== 'loot') {
		console.warn(`[Loot] no loot table with _id ${tableId}`)
		return []
	}
	const { currency, draws }: LootTable = table
	const lines: PoolItem[] = []
	for (const c of CURRENCIES) {
		const coin = currency?.[c]
		if (!coin || !passes(coin.chance, rand)) continue
		// A coin is its currency item: `GOLD` for gold (DATA-MODEL.md 8).
		const item = [...ctx.items.entries()].find(
			([, d]) => d.isCurrency && d.id === c.toUpperCase(),
		)
		if (!item) {
			console.warn(`[Loot] no currency item for ${c}`)
			continue
		}
		lines.push({
			itemId: item[0],
			quantity: rollDice(coin.count, coin.die, rand),
		})
	}
	for (const draw of draws ?? []) {
		if (!passes(draw.chance, rand)) continue
		const picks = between(draw.count, rand)
		for (let i = 0; i < picks; i++) {
			const line = pickFrom(draw.poolId, ctx, rand)
			if (line) lines.push(line)
		}
	}
	return buildPool(lines, ctx.items)
}
