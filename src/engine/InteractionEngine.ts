import type {
	Action,
	CellKey,
	ConditionLeaf,
	FlagType,
	DifficultyConfig,
	EncounterGroup,
	GiveEntry,
	Interaction,
	InteractionType,
	Kind,
	MoveResult,
	Placement,
	Qualifiers,
	Zone,
} from '@shared/types'
import type { FlagValue, PlayerCharacter, Position, PoolItem } from '@/types'
import { cellKey, lookupPlacementDef, type DefLookup } from '@/utils/content'
import {
	addPlacement,
	switchLook,
	removeObjectByUid,
	removePlacement,
	type PlacementMap,
} from '@/utils/placements'
import {
	buildPool,
	countCarried,
	receiveItem,
	takeFromInventory,
} from '@/utils/inventory'
import { addCurrency } from '@/utils/currency'
import { recruitId } from '@/utils/recruits'
import { completeQualifiers, qualifiedName } from '@/utils/qualifiers'
import { CURRENCIES } from '@/constants'
import { hasStatus, isDown } from '@/utils/status'
import { applyStatChange, type ModifyAttribute } from '@/utils/stats'
import { useContentStore } from '@/store/useContentStore'
import {
	failureMessage,
	gatherInteractions,
	giveEntries,
	isExhausted,
	resolveInteraction,
	conditionLeaves,
	missingSkill,
	rollGives,
	runKey,
	skillCheckOf,
} from '@/utils/interactions'
import { rollSkillCheck } from '@/utils/skills'

/** What the interaction engine reads and changes while it runs. */
export interface InteractionHost {
	log: (message: string) => void
	/**
	 * A global flag, or with no `flagType` or ZONE, one in this placement's own
	 * entry in the current zone's flags.
	 */
	getFlag: (
		placement: Placement,
		flag: string,
		flagType?: FlagType,
	) => FlagValue | undefined
	/** A value left out is `true`. */
	setFlag: (
		placement: Placement,
		flag: string,
		flagType?: FlagType,
		value?: FlagValue,
	) => void
	getRuns: (key: string) => number
	recordRun: (key: string) => void
	/** Whether this placement's set encounter has been won (DATA-MODEL.md 10). */
	isBeaten: (uid: string) => boolean
	getPlacements: () => PlacementMap
	setPlacements: (placements: PlacementMap) => void
	getParty: () => PlayerCharacter[]
	setParty: (party: PlayerCharacter[]) => void
	/** Opens the menu that hands out the items of a GIVE_ITEM interaction. */
	openGivePool: (pos: Position, items: PoolItem[]) => void
	/** Rolls a loot table into give menu lines (DATA-MODEL.md 10). */
	rollLoot: (tableId: string) => PoolItem[]
	/** The current zone's difficulty configuration, for rolling qualifiers. */
	getDifficulty: () => DifficultyConfig | undefined
	/**
	 * Starts a set encounter ([Combat 7]). A win marks the barrier placement
	 * beaten and removes it, unless `keepOnWin`; a flee leaves it where it is
	 * and shows `fleeText` (DATA-MODEL.md 10).
	 */
	startEncounter: (
		groups: EncounterGroup[],
		barrier: { pos: Position; uid: string },
		options: {
			keepOnWin?: boolean
			stayOnFlee?: boolean
			fleeText?: string
			onWin?: () => void // run on a win only, never a flee
		},
	) => void
	/**
	 * A random encounter space's roll ([Combat 12]): the difficulty
	 * configuration's chance and pool. Starts combat on a success. Returns
	 * false when the zone has random encounters off, so the space did nothing.
	 */
	rollRandomEncounter: () => boolean
}

export class InteractionEngine {
	private isWithinBounds(pos: Position, zone: Zone): boolean {
		const { width, height } = zone.dimensions || { width: 0, height: 0 }
		return pos.x >= 0 && pos.x < width && pos.y >= 0 && pos.y < height
	}

	/**
	 * A cell is blocked if its terrain is not walkable or any placement in its
	 * stack is solid (DATA-MODEL.md 1.4).
	 */
	public evaluateMove(
		currentPos: Position,
		dx: number,
		dy: number,
		zone: Zone,
		placements: Partial<Record<CellKey, Placement[]>>,
		defs: DefLookup,
	): MoveResult {
		const nextPos = { x: currentPos.x + dx, y: currentPos.y + dy }
		if (!this.isWithinBounds(nextPos, zone)) {
			return {
				canMove: false,
				nextPos: currentPos,
				blockReason: 'The edge of the area blocks your path.',
			}
		}

		const targetTile = defs.tiles.get(zone.terrain[nextPos.y]?.[nextPos.x])
		if (!targetTile) {
			return {
				canMove: false,
				nextPos: currentPos,
				blockReason: 'An impenetrable barrier blocks your way.',
			}
		}

		// Unchanged from before: an unset isWalkable counts as blocked.
		if (!targetTile.isWalkable) {
			return {
				canMove: false,
				nextPos: currentPos,
				targetTile,
				blockReason: `${targetTile.name} blocks your path!`,
			}
		}

		for (const placement of placements[cellKey(nextPos.x, nextPos.y)] ?? []) {
			const def = lookupPlacementDef(defs, placement)
			// A merchant is a person standing there: solid, and talked to.
			if (def?.kind === 'merchant' || (def?.kind === 'object' && def.isSolid)) {
				return {
					canMove: false,
					nextPos: currentPos,
					targetTile,
					blockReason: `${def.name} blocks your path!`,
				}
			}
		}

		return {
			canMove: true,
			nextPos,
			targetTile,
		}
	}

	/** The top placement of a cell and its interactions for a trigger, minus used-up ones. */
	private activeInteractions(
		on: InteractionType,
		pos: Position,
		defs: DefLookup,
		host: InteractionHost,
		target?: Placement,
	) {
		const stack = host.getPlacements()[cellKey(pos.x, pos.y)]
		const top = target ?? stack?.[stack.length - 1]
		if (!top) return undefined
		const def = lookupPlacementDef(defs, top)
		// A used-up interaction is skipped from then on (DATA-MODEL 4.2).
		const candidates = gatherInteractions(top, def, on).filter(
			(i) => !isExhausted(i, host.getRuns(runKey(top, i))),
		)
		return candidates.length > 0 ? { top, def, candidates } : undefined
	}

	/**
	 * What a trigger on this cell needs before it can run: `none` (nothing
	 * there reacts to it), `free` (it can just run), `item` (a HAS_ITEM
	 * condition, so a character must be chosen to be checked, [Game 18]) or
	 * `character` (only a skill check, which needs who but no item).
	 */
	public requirementFor(
		on: InteractionType,
		pos: Position,
		defs: DefLookup,
		host: InteractionHost,
	): 'none' | 'free' | 'character' | 'item' {
		const found = this.activeInteractions(on, pos, defs, host)
		if (!found) return 'none'
		const leaves = found.candidates
			.flatMap((i) => i.conditions ?? [])
			.flatMap(conditionLeaves)
		if (leaves.some((c) => c.type === 'HAS_ITEM')) return 'item'
		return leaves.some((c) => c.type === 'SKILL_CHECK') ? 'character' : 'free'
	}

	/**
	 * Runs what a trigger does on the top placement of a cell (DATA-MODEL 4.1).
	 * Returns true when the cell had an interaction for this trigger, whether
	 * it ran or its conditions failed, so the caller knows it was handled.
	 * `picked` is the item a character chose to use on it ([Game 32]); HAS_ITEM
	 * then checks that item only.
	 */
	public trigger(
		on: InteractionType,
		pos: Position,
		defs: DefLookup,
		host: InteractionHost,
		actor?: PlayerCharacter,
		picked?: string,
		target?: Placement, // instead of the top of the cell
	): boolean {
		const found = this.activeInteractions(on, pos, defs, host, target)
		if (!found) return false
		const { top, def, candidates } = found

		const check = (c: ConditionLeaf) =>
			this.conditionPasses(c, host, top, actor, picked)
		const { run, failed } = resolveInteraction(candidates, check)
		// Only said to a chosen character: a bump or a talk picks nobody.
		const lacked = actor && !run ? missingSkill(failed, check) : undefined
		if (run) {
			const passed = !actor || this.rollCheck(run, top, actor, host)
			const actions = passed ? run.actions : (run.failActions ?? [])
			// Gives are rolled before any action runs. A failed item is left out
			// on its own; if every one fails, nothing runs and nothing is counted,
			// the interaction's limit included.
			const rolled = rollGives(top, { ...run, actions }, (key) =>
				host.getRuns(key),
			)
			if (rolled.nothing) {
				host.log('> Nothing there!')
				return true
			}
			for (const key of rolled.counted) host.recordRun(key)
			// Counted when it runs; failed conditions and checks use nothing up.
			if (passed && run.limit !== undefined) host.recordRun(runKey(top, run))
			// GIVE_ITEMs are pooled and handed out together afterwards.
			const gives: PoolItem[] = []
			actions.forEach((action, index) => {
				this.runAction(action, top, pos, host, gives, rolled.byAction[index], {
					defs,
					source: def?.name ?? 'Something',
					actor,
				})
			})
			const pool = buildPool(gives, defs.items)
			if (pool.length > 0) host.openGivePool(pos, pool)
		} else if (lacked) {
			host.log(`> You can't do that without ${this.skillName(lacked)}!`)
		} else if (picked !== undefined) {
			host.log('> Cannot use item on this!')
		} else {
			host.log(`> ${failureMessage(failed, def) ?? 'Nothing happens.'}`)
		}
		return true
	}

	/**
	 * Whether a portal takes the party (tools DATA-MODEL 1.3): it does with no
	 * ENTER interaction, or when one passes, which then runs. Otherwise the hint
	 * is logged. The portal is named because something may lie on top of it.
	 */
	public passesEntry(
		portal: Placement,
		pos: Position,
		defs: DefLookup,
		host: InteractionHost,
	): boolean {
		const found = this.activeInteractions('ENTER', pos, defs, host, portal)
		if (!found) return true
		// Checked before it runs, since its actions may change the answer.
		const { run } = resolveInteraction(found.candidates, (c) =>
			this.conditionPasses(c, host, portal),
		)
		this.trigger('ENTER', pos, defs, host, undefined, undefined, portal)
		return !!run
	}

	private skillName(skillId: string): string {
		return useContentStore.getState().skills.get(skillId)?.name ?? 'the skill'
	}

	/**
	 * Rolls the check of the interaction about to run and says how it went
	 * (tools DATA-MODEL 17.1). With no check, or no target number, it passes.
	 */
	private rollCheck(
		interaction: Interaction,
		placement: Placement,
		actor: PlayerCharacter,
		host: InteractionHost,
	): boolean {
		const check = skillCheckOf(interaction)
		if (!check) return true
		let targetNumber: number | undefined
		if (check.custom) {
			const value = placement.customValues?.[check.slot]
			if (value?.type === 'SKILL_CHECK') targetNumber = value.targetNumber
		} else {
			targetNumber = check.targetNumber
		}
		const name = this.skillName(check.skillId)
		if (targetNumber === undefined) {
			host.log(`> ${name} succeeds!`)
			return true
		}
		const level =
			actor.skills?.find((s) => s.skillId === check.skillId)?.points ?? 0
		const { total, success } = rollSkillCheck(level, targetNumber)
		host.log(
			`> ${name} ${success ? 'succeeds' : 'fails'}! (${total} vs ${targetNumber})`,
		)
		return success
	}

	// A flag is set once it has a value other than false.
	private isFlagSet(
		host: InteractionHost,
		placement: Placement,
		flag: string,
		flagType?: FlagType,
	): boolean {
		const value = host.getFlag(placement, flag, flagType)
		return value !== undefined && value !== false
	}

	// HAS_ITEM checks the chosen character's own inventory ([Game 18]). With no
	// character chosen (the talk command, [Game 25]) it checks the whole party.
	// A condition that can't be evaluated fails, so the fallback interaction is
	// tried.
	private conditionPasses(
		condition: ConditionLeaf,
		host: InteractionHost,
		placement: Placement,
		actor?: PlayerCharacter,
		picked?: string,
	): boolean | undefined {
		switch (condition.type) {
			// Having the skill passes; the roll comes once the row is picked.
			case 'SKILL_CHECK':
				return !!actor?.skills?.some((s) => s.skillId === condition.skillId)
			case 'FLAG_SET':
				return this.isFlagSet(
					host,
					placement,
					condition.flag,
					condition.flagType,
				)
			// The placement the interaction is on ([Currency 17]).
			case 'ENCOUNTER_BEATEN':
				return host.isBeaten(placement.uid)
			case 'NPC_IN_PARTY': {
				const id = recruitId(condition.npcId)
				return host.getParty().some((c) => c.id === id)
			}
			case 'HAS_ITEM': {
				let wanted: { itemId?: string; amount?: number }
				if (condition.custom) {
					const value = condition.slot
						? placement.customValues?.[condition.slot]
						: undefined
					wanted = value?.type === 'HAS_ITEM' ? value : {}
				} else {
					wanted = condition
				}
				if (!wanted.itemId) return undefined
				const itemId = wanted.itemId
				// Using an item on something checks the one picked ([Game 32]).
				if (picked !== undefined && picked !== itemId) return false
				const holders = actor ? [actor] : host.getParty()
				return (
					holders.reduce((sum, c) => sum + countCarried(c, itemId), 0) >=
					(wanted.amount ?? 1)
				)
			}
		}
	}

	private runAction(
		action: Action,
		placement: Placement,
		pos: Position,
		host: InteractionHost,
		gives: PoolItem[],
		entries: GiveEntry[], // a GIVE_ITEM's items that came up
		ctx: { defs: DefLookup; source: string; actor?: PlayerCharacter },
	): void {
		switch (action.type) {
			case 'SHOW_DIALOG': {
				const text = action.custom
					? this.customDialog(action.slot, placement)
					: action.text
				if (text) host.log(`> ${text}`)
				else console.warn('[Interaction] SHOW_DIALOG has no text to show')
				return
			}
			case 'GIVE_ITEM': {
				if (giveEntries(action, placement).length === 0) {
					console.warn('[Interaction] GIVE_ITEM has no item to give')
				}
				for (const entry of entries) {
					this.giveEntry(entry, host, gives, ctx.defs)
				}
				return
			}
			case 'TAKE_ITEM': {
				let taken: { itemId?: string; amount?: number }
				if (action.custom) {
					const value = action.slot
						? placement.customValues?.[action.slot]
						: undefined
					taken = value?.type === 'TAKE_ITEM' ? value : {}
				} else {
					taken = action
				}
				if (!taken.itemId) {
					console.warn('[Interaction] TAKE_ITEM has no item to take')
					return
				}
				this.takeItem(taken.itemId, taken.amount ?? 1, host, ctx)
				return
			}
			case 'GIVE_CURRENCY':
				this.giveCurrency(action.slot, placement, host)
				return
			case 'SET_FLAG':
				host.setFlag(placement, action.flag, action.flagType, action.value)
				return
			case 'MODIFY_ATTRIBUTE':
				this.modifyAttribute(action, host)
				return
			case 'SWITCH_LOOK':
				host.setPlacements(switchLook(host.getPlacements(), pos, placement.uid))
				return
			case 'REMOVE_SELF':
				host.setPlacements(
					removePlacement(host.getPlacements(), pos, placement.uid),
				)
				return
			case 'RANDOM_ENCOUNTER': {
				// A space that isn't repeatable is gone after its roll, whether or
				// not anything appeared. In a zone with encounters off it rolls
				// nothing and stays.
				const value = action.slot
					? placement.customValues?.[action.slot]
					: undefined
				const repeatable =
					value?.type === 'RANDOM_ENCOUNTER' && !!value.repeatable
				const rolled = host.rollRandomEncounter()
				if (rolled && !repeatable) {
					host.setPlacements(
						removePlacement(host.getPlacements(), pos, placement.uid),
					)
				}
				return
			}
			case 'REMOVE_OBJECT': {
				// The target is named on the placement, by uid ([Game 26]).
				const value = action.slot
					? placement.customValues?.[action.slot]
					: undefined
				const uid =
					value?.type === 'REMOVE_OBJECT' ? value.targetUid : undefined
				if (!uid) {
					console.warn('[Interaction] REMOVE_OBJECT has no target')
					return
				}
				const next = removeObjectByUid(host.getPlacements(), uid)
				if (!next) {
					console.warn(
						`[Interaction] REMOVE_OBJECT: no object placement with uid ${uid}`,
					)
					return
				}
				host.setPlacements(next)
				return
			}
			case 'SPAWN':
				this.spawn(action, placement, pos, host)
				return
			case 'SPAWN_MONSTER': {
				const value = action.slot
					? placement.customValues?.[action.slot]
					: undefined
				if (value?.type !== 'SPAWN_MONSTER' || !value.groups?.length) {
					console.warn('[Interaction] SPAWN_MONSTER has no groups')
					return
				}
				const { winFlag } = value
				host.startEncounter(
					value.groups,
					{ pos, uid: placement.uid },
					{
						keepOnWin: value.keepOnWin,
						stayOnFlee: value.stayOnFlee,
						fleeText: value.fleeText,
						onWin:
							winFlag &&
							(() =>
								host.setFlag(
									placement,
									winFlag.flag,
									winFlag.flagType,
									undefined,
								)),
					},
				)
				return
			}
			// A lair's treasure: its placement's table, into the give menu with
			// the interaction's other gives (DATA-MODEL.md 10).
			case 'GIVE_LOOT': {
				const value = action.slot
					? placement.customValues?.[action.slot]
					: undefined
				if (value?.type !== 'GIVE_LOOT' || !value.tableId) {
					console.warn('[Interaction] GIVE_LOOT has no table')
					return
				}
				gives.push(...host.rollLoot(value.tableId))
				return
			}
			default:
				console.warn(`[Interaction] action ${action.type} is not implemented`)
		}
	}

	/** One item of a give: to the whole party at once, or into the pool. */
	private giveEntry(
		entry: GiveEntry,
		host: InteractionHost,
		gives: PoolItem[],
		defs: DefLookup,
	): void {
		const quantity = entry.amount ?? 1
		if (entry.target === 'party') {
			this.giveToParty(
				entry.itemId,
				quantity,
				entry.qualifiers,
				host,
				gives,
				defs,
			)
			return
		}
		// A set qualifier is kept; a missing one is rolled here, once, so the
		// pool and anything left on the cell agree ([Game 24]).
		const qualifiers = completeQualifiers(
			defs.items.get(entry.itemId),
			entry.qualifiers,
			host.getDifficulty(),
		)
		gives.push({
			itemId: entry.itemId,
			quantity,
			...(qualifiers && { qualifiers }),
		})
	}

	/**
	 * A GIVE_ITEM to the party ([Currency 10]): every member receives the full
	 * amount, with no menu. A share too heavy for its member joins the give
	 * pool, so it can go to someone else or be left on the cell.
	 */
	private giveToParty(
		itemId: string,
		quantity: number,
		authored: Qualifiers | undefined,
		host: InteractionHost,
		gives: PoolItem[],
		defs: DefLookup,
	): void {
		const def = defs.items.get(itemId)
		if (!def) {
			console.warn(`[Interaction] GIVE_ITEM: no item with _id ${itemId}`)
			return
		}
		const party = host.getParty().map((member) => {
			// Rolled per member: each one's is a separate piece.
			const qualifiers = completeQualifiers(def, authored, host.getDifficulty())
			const received = receiveItem(
				member,
				itemId,
				def,
				quantity,
				defs.items,
				qualifiers,
			)
			if (!received) {
				host.log(`> Too heavy for ${member.name}!`)
				gives.push({ itemId, quantity, ...(qualifiers && { qualifiers }) })
				return member
			}
			host.log(
				`> ${member.name} takes ${qualifiedName(def.name, qualifiers)}${quantity > 1 ? ` x${quantity}` : ''}.`,
			)
			return received
		})
		host.setParty(party)
	}

	/**
	 * Pays the amounts the placement lists ([Currency 10]): to every party
	 * member in full, or to the first character. Blank = nothing happens.
	 */
	private giveCurrency(
		slot: string | undefined,
		placement: Placement,
		host: InteractionHost,
	): void {
		const value = slot ? placement.customValues?.[slot] : undefined
		const given = value?.type === 'GIVE_CURRENCY' ? value : undefined
		const coins = CURRENCIES.flatMap((currency) => {
			const amount = given?.amounts?.[currency]
			return amount ? [{ currency, amount }] : []
		})
		if (coins.length === 0) {
			console.warn('[Interaction] GIVE_CURRENCY has no amounts')
			return
		}
		const party = host.getParty()
		const first = this.firstCharacter(party)
		const receivers = given?.target === 'party' ? party : first ? [first] : []
		const text = coins.map((c) => `${c.amount} ${c.currency}`).join(', ')
		host.setParty(
			party.map((member) =>
				receivers.includes(member)
					? coins.reduce((m, c) => addCurrency(m, c.currency, c.amount), member)
					: member,
			),
		)
		for (const member of receivers) {
			host.log(`> ${member.name} receives ${text}.`)
		}
	}

	/** The first party member by order who is still standing, else the first. */
	private firstCharacter(
		party: PlayerCharacter[],
	): PlayerCharacter | undefined {
		const ordered = [...party].sort((a, b) => a.order - b.order)
		return ordered.find((c) => !isDown(c)) ?? ordered[0]
	}

	/**
	 * Takes `amount` of an item from the party ([Inventory 26]): the character
	 * who triggered the interaction first, then the rest in party order, across
	 * as many piles as it takes. All or nothing: if the party doesn't have
	 * enough, nothing is taken. Each removal is logged with what took it.
	 */
	private takeItem(
		itemId: string,
		amount: number,
		host: InteractionHost,
		ctx: { defs: DefLookup; source: string; actor?: PlayerCharacter },
	): void {
		const item = ctx.defs.items.get(itemId)
		if (!item) {
			console.warn(`[Interaction] TAKE_ITEM: no item with _id ${itemId}`)
			return
		}
		const party = host.getParty()
		const ordered = [...party].sort((a, b) => a.order - b.order)
		const actor = ordered.find((c) => c.id === ctx.actor?.id)
		const scan = actor
			? [actor, ...ordered.filter((c) => c !== actor)]
			: ordered

		if (scan.reduce((sum, c) => sum + countCarried(c, itemId), 0) < amount) {
			console.warn(
				`[Interaction] TAKE_ITEM: the party lacks ${amount} ${item.name}`,
			)
			return
		}

		let remaining = amount
		const changed = new Map<string, PlayerCharacter>()
		for (const member of scan) {
			if (remaining === 0) break
			const result = takeFromInventory(member, itemId, remaining)
			if (result.taken === 0) continue
			remaining -= result.taken
			changed.set(member.id, result.character)
			host.log(
				`> ${ctx.source} takes ${item.name}${result.taken > 1 ? ` x${result.taken}` : ''} from ${member.name}.`,
			)
		}
		host.setParty(party.map((c) => changed.get(c.id) ?? c))
	}

	/** Adds a def to the top of this cell's stack at runtime. */
	private spawn(
		action: Extract<Action, { type: 'SPAWN' }>,
		placement: Placement,
		pos: Position,
		host: InteractionHost,
	): void {
		let spawned: {
			defKind?: Kind
			defId?: string
			quantity?: number
			qualifiers?: Qualifiers
		}
		if (action.custom) {
			const value = action.slot
				? placement.customValues?.[action.slot]
				: undefined
			spawned = value?.type === 'SPAWN' ? value : {}
		} else {
			spawned = action
		}
		if (!spawned.defKind || !spawned.defId) {
			console.warn('[Interaction] SPAWN has nothing to spawn')
			return
		}
		host.setPlacements(
			addPlacement(host.getPlacements(), pos, {
				uid: crypto.randomUUID(),
				defKind: spawned.defKind,
				defId: spawned.defId,
				...(spawned.quantity !== undefined && { quantity: spawned.quantity }),
				// Kept as authored; a missing value is rolled when it is picked up.
				...(spawned.qualifiers && { qualifiers: spawned.qualifiers }),
			}),
		)
	}

	private modifyAttribute(
		action: ModifyAttribute,
		host: InteractionHost,
	): void {
		const party = host.getParty()
		const targets = this.statTargets(action, party)
		if (targets.length === 0) return

		const changed = new Map<string, PlayerCharacter>()
		for (const character of targets) {
			const change = applyStatChange(
				character,
				action,
				useContentStore.getState().classes,
			)
			if (!change) {
				// level: not built yet.
				console.warn(
					`[Interaction] MODIFY_ATTRIBUTE ${action.attribute} is not implemented`,
				)
				return
			}
			changed.set(character.id, change.character)
			host.log(`> ${change.message}`)
		}
		host.setParty(party.map((c) => changed.get(c.id) ?? c))
	}

	// TODO [Game 5]: who "the character" is when nobody chooses (DATA-MODEL
	// 4.4). Until a chooser exists it is the first party member still standing.
	private statTargets(
		action: ModifyAttribute,
		party: PlayerCharacter[],
	): PlayerCharacter[] {
		const standing = party.filter((c) => !isDown(c))
		if (action.target === 'party') {
			// A downed member can't be hurt or healed by a current-HP change,
			// except that healing reaches the unconscious ([Status 3]).
			const isCurrentHp = action.attribute === 'hp' && action.bar !== 'max'
			if (!isCurrentHp) return party
			return action.amount > 0
				? party.filter((c) => !isDown(c) || hasStatus(c, 'unconscious'))
				: standing
		}
		const first = standing[0] ?? party[0]
		return first ? [first] : []
	}

	/** A custom dialog's text, from the placement's value for the def's slot. */
	private customDialog(
		slot: string | undefined,
		placement: Placement,
	): string | undefined {
		const value = slot ? placement.customValues?.[slot] : undefined
		return value?.type === 'SHOW_DIALOG' ? value.text : undefined
	}
}

let instance: InteractionEngine | null = null
export const getInteractionEngine = (): InteractionEngine => {
	if (!instance) instance = new InteractionEngine()
	return instance
}
