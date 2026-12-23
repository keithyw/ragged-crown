import type { MerchantDef, Placement } from '@shared/types'
import { CURRENCY_VALUES } from '@/constants'
import { zoneLoaderService } from '@/services'
import { useContentStore } from '@/store/useContentStore'
import { useGameStore } from '@/store/useGameStore'
import {
	addCurrency,
	addToInventory,
	bronzeOf,
	dayOf,
	fitsInInventory,
	gatherCurrency,
	pay,
	removeFromInventory,
	sameQualifiers,
	rollStock,
	sellableEntries,
	unitPrice,
} from '@/utils'
import type { MerchantRuntime, PlayerCharacter } from '@/types'

// Trading with a placed merchant ([Merchants 6], tools DATA-MODEL.md 24). The
// pure parts are in `utils/trade.ts`; this applies them to the stores. A
// refused try returns `{ problem }` and changes nothing.

export type TradeResult = { ok: true } | { problem: string }

/** Merchant types whose placement has a stock to trade; the others differ ([Merchants 7], [Merchants 8]). */
const TRADES_GOODS = ['trader', 'blacksmith', 'bowyer', 'armorer']

/** Gold is the standard: a merchant's cap is its `maxCurrency` in bronze. */
const capOf = (placement: Placement): number =>
	placement.maxCurrency !== undefined
		? placement.maxCurrency * CURRENCY_VALUES.gold
		: Number.POSITIVE_INFINITY

const placementByUid = (uid: string): Placement | undefined => {
	for (const stack of Object.values(
		useGameStore.getState().runtimePlacements,
	)) {
		const found = stack?.find((p) => p.uid === uid)
		if (found) return found
	}
	return undefined
}

const merchantOf = (placement: Placement): MerchantDef | undefined => {
	const def = useContentStore.getState().entities.get(placement.defId)
	return def?.kind === 'merchant' ? def : undefined
}

class TradeEngine {
	/** The merchant's runtime state, rolled on the first trade and again each new day. */
	private refresh(placement: Placement): MerchantRuntime {
		const game = useGameStore.getState()
		const today = dayOf(game.minutes)
		const held = game.merchantRuntimes[placement.uid]
		if (held && held.day === today) return held
		const content = useContentStore.getState()
		const next: MerchantRuntime = {
			day: today,
			// A fresh restock: the whole stock rerolled, the currency full again.
			stock: placement.stock
				? rollStock(placement.stock, !!placement.isFixedStock, {
						tables: content.lootTables,
						items: content.items,
						config: zoneLoaderService.configFor(game.currentZone),
					})
				: [],
			currency: capOf(placement),
		}
		game.setMerchantRuntime(placement.uid, next)
		return next
	}

	/** Opens the trade menu for a merchant placement, or says why not. */
	public open(placement: Placement): void {
		const store = useGameStore.getState()
		const merchant = merchantOf(placement)
		if (!merchant) return
		if (!TRADES_GOODS.includes(merchant.merchantType)) {
			store.addLog(`> ${merchant.name} has nothing to trade yet.`)
			return
		}
		this.refresh(placement)
		store.setTrade({ uid: placement.uid })
	}

	public close(): void {
		useGameStore.getState().setTrade(null)
	}

	public buy(
		characterId: string,
		lineUid: string,
		quantity: number,
	): TradeResult {
		const game = useGameStore.getState()
		const placement = placementByUid(game.trade?.uid ?? '')
		const character = game.party.find((c) => c.id === characterId)
		if (!placement || !character) return { problem: 'Nobody is trading.' }
		const runtime = this.refresh(placement)
		const line = runtime.stock.find((l) => l.uid === lineUid)
		const items = useContentStore.getState().items
		const def = line ? items.get(line.itemId) : undefined
		if (!line || !def) return { problem: 'That is no longer for sale.' }
		const unit = unitPrice(def, placement.priceAdjustment)
		if (!unit) return { problem: 'That is not for sale.' }
		if (quantity < 1 || quantity > line.quantity) {
			return { problem: `Only ${line.quantity} left.` }
		}
		const total = { currency: unit.currency, amount: unit.amount * quantity }
		if (!fitsInInventory(character, def, quantity, items)) {
			return { problem: 'Too heavy!' }
		}
		const paid = pay(character, total)
		if (!paid) return { problem: 'Not enough money.' }
		this.replaceCharacter(
			addToInventory(paid, line.itemId, def, quantity, line.qualifiers),
		)
		game.setMerchantRuntime(placement.uid, {
			...runtime,
			stock: runtime.stock
				.map((l) =>
					l.uid === lineUid ? { ...l, quantity: l.quantity - quantity } : l,
				)
				.filter((l) => l.quantity > 0),
			currency: Math.min(capOf(placement), runtime.currency + bronzeOf(total)),
		})
		return { ok: true }
	}

	public sell(
		characterId: string,
		entryUid: string,
		quantity: number,
	): TradeResult {
		const game = useGameStore.getState()
		const placement = placementByUid(game.trade?.uid ?? '')
		const character = game.party.find((c) => c.id === characterId)
		if (!placement || !character) return { problem: 'Nobody is trading.' }
		const runtime = this.refresh(placement)
		const items = useContentStore.getState().items
		const entry = sellableEntries(
			character,
			items,
			merchantOf(placement)?.merchantType,
		).find((e) => e.uid === entryUid)
		const def = entry ? items.get(entry.itemId) : undefined
		if (!entry || !def) return { problem: 'That cannot be sold.' }
		const unit = unitPrice(def, placement.priceAdjustment)
		const have = entry.quantity ?? 1
		if (!unit || quantity < 1 || quantity > have) {
			return { problem: 'That cannot be sold.' }
		}
		const total = { currency: unit.currency, amount: unit.amount * quantity }
		if (bronzeOf(total) > runtime.currency) {
			return {
				problem: `${merchantOf(placement)?.name ?? 'The merchant'} cannot afford that.`,
			}
		}
		const rest: PlayerCharacter =
			quantity === have
				? removeFromInventory(character, entryUid)
				: {
						...character,
						inventory: (character.inventory ?? []).map((e) =>
							e.uid === entryUid ? { ...e, quantity: have - quantity } : e,
						),
					}
		this.replaceCharacter(addCurrency(rest, total.currency, total.amount))
		// What the party sold joins the stock until the next restock, so it can
		// be bought back (at the same adjusted price).
		const same = runtime.stock.find(
			(l) =>
				l.itemId === entry.itemId &&
				sameQualifiers(l.qualifiers, entry.qualifiers),
		)
		game.setMerchantRuntime(placement.uid, {
			...runtime,
			stock: same
				? runtime.stock.map((l) =>
						l === same ? { ...l, quantity: l.quantity + quantity } : l,
					)
				: [
						...runtime.stock,
						{
							uid: crypto.randomUUID(),
							itemId: entry.itemId,
							quantity,
							...(entry.qualifiers && { qualifiers: entry.qualifiers }),
						},
					],
			currency: runtime.currency - bronzeOf(total),
		})
		return { ok: true }
	}

	/** Moves everyone's coins onto one character ([Currency 11]). */
	public pool(characterId: string): void {
		const game = useGameStore.getState()
		game.setParty(gatherCurrency(game.party, characterId))
	}

	private replaceCharacter(next: PlayerCharacter): void {
		const game = useGameStore.getState()
		game.setParty(game.party.map((c) => (c.id === next.id ? next : c)))
	}
}

export const tradeEngine = new TradeEngine()
