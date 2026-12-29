import type {
	DrinkType,
	MealType,
	MerchantDef,
	Placement,
	RoomType,
} from '@shared/types'
import { CURRENCY_VALUES, DRINKS, MEALS, ROOMS } from '@/constants'
import { zoneLoaderService } from '@/services'
import { useCharacterCreationStore } from '@/store/useCharacterCreationStore'
import { useContentStore } from '@/store/useContentStore'
import { useGameStore } from '@/store/useGameStore'
import { partyLimit } from '@/utils/character'
import {
	addCurrency,
	addToInventory,
	bronzeOf,
	classPointsLeft,
	classRefusal,
	completeQualifiers,
	dayOf,
	fitsInInventory,
	gatherCurrency,
	isRecruit,
	openRecruits,
	pay,
	removeFromInventory,
	REST_MINUTES,
	restedParty,
	sameQualifiers,
	rollStock,
	sellableEntries,
	skillRefusal,
	unitPrice,
	withAttributes,
	withClass,
	withSkill,
	type Price,
} from '@/utils'
import type { Attributes, MerchantRuntime, PlayerCharacter } from '@/types'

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

/** The party always keeps one member. */
const MIN_PARTY_SIZE = 1

/** The party in order, numbered 1, 2, 3... after someone leaves or joins. */
const numbered = (party: PlayerCharacter[]): PlayerCharacter[] =>
	[...party]
		.sort((a, b) => a.order - b.order)
		.map((c, i) => ({ ...c, order: i + 1 }))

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
		if (merchant.merchantType === 'innkeeper') {
			this.refresh(placement)
			store.setInn({ uid: placement.uid })
			return
		}
		if (merchant.merchantType === 'barkeep') {
			this.refresh(placement)
			store.setTavern({ uid: placement.uid })
			return
		}
		if (merchant.merchantType === 'trainer') {
			store.setTrainer({ uid: placement.uid })
			return
		}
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

	public closeTrainer(): void {
		useGameStore.getState().setTrainer(null)
	}

	/**
	 * The character takes a class the trainer offers; free for now
	 * ([Trainers 12]). `attributes` is what they chose with it ([Trainers 5]).
	 */
	public takeClass(
		characterId: string,
		classId: string,
		attributes?: Attributes,
	): TradeResult {
		const game = useGameStore.getState()
		const placement = placementByUid(game.trainer?.uid ?? '')
		const character = game.party.find((c) => c.id === characterId)
		const def = useContentStore.getState().classes.get(classId)
		if (!character || !def || !placement?.classIds?.includes(classId)) {
			return { problem: 'That is not taught here.' }
		}
		const problem = classRefusal(
			character,
			def,
			classPointsLeft(game.globalFlags),
		)
		if (problem) return { problem }
		const classed = withClass(character, classId)
		this.replaceCharacter(
			attributes ? withAttributes(classed, attributes) : classed,
		)
		const spent = game.globalFlags.classPointsSpent
		game.setGlobalFlag(
			'classPointsSpent',
			(typeof spent === 'number' ? spent : 0) + def.pointCost,
		)
		game.addLog(`> ${character.name} is now a level 1 ${def.name}.`)
		return { ok: true }
	}

	/** The character buys a skill at this trainer's price ([Trainers 12]). */
	public buySkill(characterId: string, skillId: string): TradeResult {
		const game = useGameStore.getState()
		const placement = placementByUid(game.trainer?.uid ?? '')
		const character = game.party.find((c) => c.id === characterId)
		const { skills, classes } = useContentStore.getState()
		const skill = skills.get(skillId)
		if (!character || !skill || !placement?.skillIds?.includes(skillId)) {
			return { problem: 'That is not taught here.' }
		}
		const taughtClasses = (character.classes ?? []).flatMap((c) =>
			placement.classIds?.includes(c.classId)
				? (classes.get(c.classId) ?? [])
				: [],
		)
		const price = unitPrice(skill, placement.priceAdjustment)
		const problem = skillRefusal(character, skillId, taughtClasses, price)
		if (problem) return { problem }
		const paid = price && pay(character, price)
		if (!paid) return { problem: 'Not enough money.' }
		this.replaceCharacter(withSkill(paid, skillId))
		game.addLog(`> ${character.name} learns ${skill.name}.`)
		return { ok: true }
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

	public closeInn(): void {
		useGameStore.getState().setInn(null)
	}

	/**
	 * Rents a room for the night ([Merchants 7]): the active character pays the
	 * room's price (the base price with the placement's adjustment) and the party
	 * rests as in a bed: 8 hours, healed, never interrupted, no food.
	 */
	public rent(characterId: string, room: RoomType): TradeResult {
		const game = useGameStore.getState()
		const placement = placementByUid(game.inn?.uid ?? '')
		const character = game.party.find((c) => c.id === characterId)
		if (!placement || !character) return { problem: 'Nobody is at the inn.' }
		if (!placement.rooms?.includes(room)) {
			return { problem: 'That room is not offered.' }
		}
		const unit = unitPrice(
			{ value: ROOMS[room].price },
			placement.priceAdjustment,
		)
		if (!unit) return { problem: 'That room is not offered.' }
		const paid = pay(character, unit)
		if (!paid) return { problem: 'Not enough money.' }
		const runtime = this.refresh(placement)
		this.replaceCharacter(paid)
		game.setMerchantRuntime(placement.uid, {
			...runtime,
			currency: Math.min(capOf(placement), runtime.currency + bronzeOf(unit)),
		})
		game.passTime(REST_MINUTES)
		game.setParty(restedParty(useGameStore.getState().party))
		game.addLog(
			`> The party sleeps in the ${ROOMS[room].label.toLowerCase()} for 8 hours.`,
		)
		game.setInn(null)
		return { ok: true }
	}

	public closeTavern(): void {
		useGameStore.getState().setTavern(null)
	}

	/** The character pays the barkeep: the coin joins what it holds, up to its limit. */
	private payBarkeep(
		placement: Placement,
		characterId: string,
		price: Price,
	): TradeResult {
		const game = useGameStore.getState()
		const character = game.party.find((c) => c.id === characterId)
		if (!character) return { problem: 'Nobody is at the bar.' }
		const paid = pay(character, price)
		if (!paid) return { problem: 'Not enough money.' }
		const runtime = this.refresh(placement)
		this.replaceCharacter(paid)
		game.setMerchantRuntime(placement.uid, {
			...runtime,
			currency: Math.min(capOf(placement), runtime.currency + bronzeOf(price)),
		})
		return { ok: true }
	}

	/**
	 * A drink or a meal ([Merchants 8]): the active character pays the base price
	 * with the placement's adjustment. It does nothing else yet.
	 */
	public buyServing(
		characterId: string,
		kind: 'drink' | 'meal',
		which: DrinkType | MealType,
	): TradeResult {
		const game = useGameStore.getState()
		const placement = placementByUid(game.tavern?.uid ?? '')
		if (!placement) return { problem: 'Nobody is at the bar.' }
		const offered: readonly string[] =
			(kind === 'drink' ? placement.drinks : placement.meals) ?? []
		if (!offered.includes(which)) return { problem: 'That is not served.' }
		const entry =
			kind === 'drink' ? DRINKS[which as DrinkType] : MEALS[which as MealType]
		const unit = unitPrice({ value: entry.price }, placement.priceAdjustment)
		if (!unit) return { problem: 'That is not served.' }
		const result = this.payBarkeep(placement, characterId, unit)
		if ('problem' in result) return result
		const character = useGameStore
			.getState()
			.party.find((c) => c.id === characterId)
		game.addLog(
			`> ${character?.name ?? 'Someone'} orders ${kind === 'drink' ? 'a drink' : 'a meal'}: ${entry.label.toLowerCase()}.`,
		)
		return result
	}

	/**
	 * Buys a rumor ([Merchants 8]): its own price, not adjusted, or free. The full
	 * text goes to the log and comes back for the menu. A rumor already heard is
	 * read again free.
	 */
	public buyRumor(
		characterId: string,
		rumorUid: string,
	): { text: string } | { problem: string } {
		const game = useGameStore.getState()
		const placement = placementByUid(game.tavern?.uid ?? '')
		const rumor = placement?.rumors?.find((r) => r.uid === rumorUid)
		if (!placement || !rumor) return { problem: 'Nobody is at the bar.' }
		const heard = (game.heardRumors[placement.uid] ?? []).includes(rumorUid)
		if (!heard && rumor.price) {
			const result = this.payBarkeep(placement, characterId, rumor.price)
			if ('problem' in result) return result
		}
		game.hearRumor(placement.uid, rumorUid)
		game.addLog(`> Rumor: ${rumor.text}`)
		return { text: rumor.text }
	}

	/** Who waits at this inn, until added back. */
	public waiting(uid: string): PlayerCharacter[] {
		return useGameStore.getState().innRosters[uid] ?? []
	}

	/**
	 * A party member stays at the inn. The party keeps at least one member, and
	 * at least one created character ([Merchants 11]).
	 */
	public leaveParty(characterId: string): TradeResult {
		const game = useGameStore.getState()
		const uid = game.inn?.uid
		const member = game.party.find((c) => c.id === characterId)
		if (!uid || !member) return { problem: 'Nobody is at the inn.' }
		const keepsEveryone = Object.values(game.runtimePlacements).some((stack) =>
			stack?.some((p) => p.uid === uid && p.noDismiss === true),
		)
		if (keepsEveryone) {
			return { problem: 'Nobody can be left behind here.' }
		}
		if (game.party.length <= MIN_PARTY_SIZE) {
			return { problem: 'The party needs at least one member.' }
		}
		const others = game.party.filter((c) => c.id !== characterId)
		if (!isRecruit(member) && others.every(isRecruit)) {
			return { problem: 'The party needs a character of your own.' }
		}
		game.setInnRoster(uid, [...this.waiting(uid), member])
		game.setParty(numbered(others))
		return { ok: true }
	}

	/** Everyone who has joined this game: in the party or waiting at any inn. */
	private joinedIds(): Set<string> {
		const { party, innRosters } = useGameStore.getState()
		return new Set(
			[...party, ...Object.values(innRosters).flat()].map((c) => c.id),
		)
	}

	/** Created characters who never joined this game. */
	public newcomers(): PlayerCharacter[] {
		const joined = this.joinedIds()
		return useCharacterCreationStore
			.getState()
			.createdCharacters.filter((c) => !joined.has(c.id))
	}

	/** The NPCs this innkeeper offers now ([NPCs 4]). */
	public recruits(uid: string): PlayerCharacter[] {
		const content = useContentStore.getState()
		return openRecruits(
			placementByUid(uid)?.recruits ?? [],
			useGameStore.getState().globalFlags,
			this.joinedIds(),
			content.npcs,
			content.items,
		)
	}

	/** A recruit's blank quality and material, rolled as they join. */
	private outfitted(recruit: PlayerCharacter): PlayerCharacter {
		const { items } = useContentStore.getState()
		const config = zoneLoaderService.configFor(
			useGameStore.getState().currentZone,
		)
		return {
			...recruit,
			inventory: recruit.inventory?.map((e) => {
				const qualifiers = completeQualifiers(
					items.get(e.itemId),
					e.qualifiers,
					config,
				)
				return qualifiers ? { ...e, qualifiers } : e
			}),
		}
	}

	/**
	 * Someone waiting at this inn, a newcomer or a recruit joins the party if
	 * there is room. A newcomer joins as a copy: play never changes the created
	 * one.
	 */
	public joinParty(characterId: string): TradeResult {
		const game = useGameStore.getState()
		const uid = game.inn?.uid
		const recruit = uid
			? this.recruits(uid).find((c) => c.id === characterId)
			: undefined
		const member = uid
			? (this.waiting(uid).find((c) => c.id === characterId) ??
				structuredClone(this.newcomers().find((c) => c.id === characterId)) ??
				recruit)
			: undefined
		if (!uid || !member) return { problem: 'They are not waiting here.' }
		if (game.party.length >= partyLimit(game.globalFlags)) {
			return { problem: 'The party is full.' }
		}
		game.setInnRoster(
			uid,
			this.waiting(uid).filter((c) => c.id !== characterId),
		)
		const joining = member === recruit ? this.outfitted(member) : member
		game.setParty(numbered([...game.party, joining]))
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
