import { DEFAULT_STARTING_POSITION, GAME_VERSION } from '@/constants'
import {
	BaseGameEngine,
	combatEngine,
	getInteractionEngine,
	inputManager,
	InteractionEngine,
	tradeEngine,
	type InteractionHost,
} from '@/engine'
import {
	CharacterStorageService,
	dialogService,
	EncounterService,
	SaveGameService,
	zoneLoaderService,
} from '@/services'
import { useCharacterCreationStore } from '@/store/useCharacterCreationStore'
import { useDialogStore } from '@/store/useDialogStore'
import { useContentStore } from '@/store/useContentStore'
import { useGameStore } from '@/store/useGameStore'
import type {
	CharacterSheetContext,
	PlayerCharacter,
	PoolItem,
	Position,
	SaveGame,
} from '@/types'
import type {
	Currency,
	Interaction,
	Placement,
	Qualifiers,
	TileDef,
	Zone,
} from '@shared/types'
import type { StoredDoc } from '@/services/ContentSource'
import {
	addCurrency,
	addPlacement,
	addToInventory,
	canBeMoved,
	canPushOnto,
	canRestAt,
	cellKey,
	completeQualifiers,
	eatOne,
	encounterChance,
	equip,
	fallAsleep,
	findPortalAt,
	fitsInInventory,
	gatherCurrency,
	buildSave,
	applyZoneChanges,
	canCast,
	castSpell,
	isPartySpell,
	isDown,
	maxCastLevel,
	upgradeCharacter,
	upgradeSave,
	withRaisedSkills,
	type SkillRaises,
	withoutMissingAdded,
	withoutMissingItems,
	hasStatus,
	heldCurrencies,
	isOnRestableBed,
	itemRun,
	lookAt,
	lookupPlacementDef,
	partyFood,
	placementWeight,
	pushLimit,
	qualifiedName,
	receiveItem,
	removeFromInventory,
	removePlacement,
	REST_MINUTES,
	restedParty,
	restInterruption,
	rollLootTable,
	slotOf,
	thingToMove,
	unequip,
	failureMessage,
	isExhausted,
	nextUseChoice,
	checkUseCondition,
	refillableLights,
	resolveInteraction,
	runUse,
	usesOf,
	type UseChoices,
	flagEntryKey,
} from '@/utils'
import type { Cast } from '@/utils/casting'

// TODO [Game 7]: regions (dialog files) and zones are keyed differently until
// portals and saves carry a zone `_id`. Bridge: region id -> the zone's `id`.
const REGION_ZONE_IDS: Record<string, string> = {
	starter_town: 'STARTING_TOWN',
}
/** An entry's full name for the log, or "an item" when its def is missing. */
const entryName = (
	name: string | undefined,
	qualifiers?: Qualifiers,
): string => (name ? qualifiedName(name, qualifiers) : 'an item')

const regionToZoneId = (regionId: string): string =>
	REGION_ZONE_IDS[regionId] ?? regionId

export class GameEngine extends BaseGameEngine {
	private interactiveEngine: InteractionEngine = getInteractionEngine()
	private isInitialized = false
	private unbindWorldInput?: () => void
	private gameTime: number = 0

	public override async initialize(): Promise<void> {
		if (this.isInitialized) return
		inputManager.attachListeners()
		await super.initialize()
		this.isInitialized = true
	}

	protected async loadAssets(): Promise<void> {
		if (this.isInitialized || useGameStore.getState().isMapLoading) return
		useGameStore.setState({ isMapLoading: true })

		try {
			const characters = CharacterStorageService.getAll()
			const [, startingZone] = await Promise.all([
				useContentStore.getState().loadDefs(),
				zoneLoaderService.loadByDisplayId(regionToZoneId('starter_town')),
			])
			const { races } = useContentStore.getState()
			useCharacterCreationStore.setState({
				createdCharacters: characters.map((c) => upgradeCharacter(c, races)),
			})
			useGameStore.getState().setCurrentZone(startingZone)
		} catch (e) {
			console.error(e)
		} finally {
			useGameStore.setState({ isMapLoading: false })
		}
	}

	protected setupState(): void {
		if (this.isInitialized) return
		const playerPosition =
			useGameStore.getState().currentZone?.startingPosition ||
			DEFAULT_STARTING_POSITION
		useGameStore.setState({ playerPosition })
	}

	protected registerCommandHandlers(): void {
		// No static commands mapped here; input handlers are dynamic.
	}

	protected override onInitialized(): void {
		this.startGame()
	}

	public startGame(): void {
		const store = useGameStore.getState()
		store.setScreen('INTRO')
	}

	/** Starts from scratch: nothing from an earlier or loaded game ([Game 41]). */
	public async startNewGame(): Promise<void> {
		const { createdCharacters } = useCharacterCreationStore.getState()
		// The party as created, not as an earlier game left it.
		const party = useGameStore.getState().party.flatMap((member) => {
			const original = createdCharacters.find((c) => c.id === member.id)
			return original ? [structuredClone(original)] : []
		})
		useGameStore.getState().resetRuntime()
		useGameStore.setState({ party, logs: [], latestLogCount: 0 })
		await this.triggerCutScene('starter_town', 'intro')
		useGameStore.setState({
			playerPosition:
				useGameStore.getState().currentZone?.startingPosition ??
				DEFAULT_STARTING_POSITION,
		})
	}

	/** Not during a fight, or with a menu or prompt open. */
	private canSave(): boolean {
		const s = useGameStore.getState()
		return (
			s.currentZone !== null &&
			!s.isMapLoading &&
			[
				s.encounter,
				s.givePool,
				s.trade,
				s.inn,
				s.tavern,
				s.trainer,
				s.openPrompt,
				s.getPrompt,
				s.talkPrompt,
				s.lookPrompt,
				s.searchPrompt,
				s.objectUsePrompt,
				s.castPrompt,
				s.movePrompt,
				s.restPrompt,
				s.savePrompt,
			].every((open) => open === null) &&
			!s.isGameOptionsOpen
		)
	}

	/**
	 * Drops the game being played, unsaved changes and all, for the main menu
	 * ([Game 45]). The created characters are untouched.
	 */
	public quitToMainMenu(): void {
		this.unbindWorldInput?.()
		const store = useGameStore.getState()
		store.resetRuntime()
		useGameStore.setState({
			party: [],
			playerPosition: DEFAULT_STARTING_POSITION,
			logs: [],
			latestLogCount: 0,
		})
		store.setScreen('MAIN_MENU')
	}

	/**
	 * Writes the game under this title. A title already used asks first, unless
	 * `overwrite`.
	 */
	public async saveGame(title: string, overwrite = false): Promise<void> {
		const store = useGameStore.getState()
		const { currentZone } = store
		if (!title.trim() || !currentZone) return
		const thenQuit = store.savePrompt?.thenQuit
		try {
			if (!overwrite && SaveGameService.exists(title)) {
				store.setSavePrompt({
					step: 'confirm',
					title: title.trim(),
					thenQuit,
				})
				return
			}
			// When quitting, the prompt stays up so no map command runs meanwhile.
			if (!thenQuit) store.setSavePrompt(null)
			const save = await buildSave(
				{ ...store, currentZone },
				title,
				Date.now(),
				async (zoneId) =>
					(await zoneLoaderService.loadById(zoneId)).placements ?? {},
			)
			SaveGameService.save(save)
			useGameStore.setState({ saveTitle: save.title })
			store.addLog(`> Game saved as "${save.title}".`)
			if (thenQuit) this.quitToMainMenu()
		} catch (e) {
			console.error('Failed to save game:', e)
			store.setSavePrompt(null)
			store.addLog('> The game could not be saved!')
		}
	}

	/**
	 * Puts a saved game on top of today's content ([Game 41], tools
	 * DATA-MODEL.md 25.2). Returns why it couldn't, else undefined. Nothing
	 * changes unless all of it loads, and the save itself is never written.
	 */
	public async loadGame(saved: SaveGame): Promise<string | undefined> {
		if (saved.version > GAME_VERSION) {
			return 'That save was made by a newer version of the game.'
		}
		try {
			// Today's content, not what was loaded earlier in this session.
			zoneLoaderService.clearCache()
			await useContentStore.getState().loadDefs()
			const content = useContentStore.getState()
			const save = upgradeSave(saved, content)

			const zoneIds = new Set([save.currentZoneId, ...Object.keys(save.zones)])
			const zones = new Map<string, StoredDoc<Zone>>()
			await Promise.all(
				[...zoneIds].map(async (zoneId) => {
					try {
						zones.set(zoneId, await zoneLoaderService.loadById(zoneId))
					} catch (e) {
						// A deleted zone is skipped; any other failure stops the load.
						if (!(e instanceof Error && e.message.includes('HTTP 404'))) {
							throw e
						}
					}
				}),
			)
			const currentZone = zones.get(save.currentZoneId)
			if (!currentZone) {
				return 'The place this game was saved in no longer exists.'
			}

			const exists = (p: Placement) =>
				p.defKind === 'monster'
					? content.monsters.has(p.defId)
					: lookupPlacementDef(content, p) !== undefined
			const runtimes = Object.fromEntries(
				[...zones].map(([zoneId, zone]) => {
					const changes = save.zones[zoneId]
					const authored = structuredClone(zone.placements ?? {})
					return [
						zoneId,
						changes
							? applyZoneChanges(authored, withoutMissingAdded(changes, exists))
							: authored,
					]
				}),
			)
			const { [currentZone._id]: runtimePlacements, ...zoneRuntimes } = runtimes

			const canStand = this.interactiveEngine.evaluateMove(
				save.playerPosition,
				0,
				0,
				currentZone,
				runtimePlacements,
				content,
			).canMove
			const carried = (c: PlayerCharacter) =>
				withoutMissingItems(c, content.items)

			useGameStore.getState().resetRuntime()
			useGameStore.setState({
				currentZone,
				runtimePlacements,
				zoneRuntimes,
				playerPosition: canStand
					? save.playerPosition
					: (currentZone.startingPosition ?? DEFAULT_STARTING_POSITION),
				entryStack: save.entryStack.filter((e) => zones.has(e.zoneId)),
				zoneFlags: save.zoneFlags,
				globalFlags: save.globalFlags,
				interactionRuns: save.interactionRuns,
				beatenEncounters: save.beatenEncounters,
				merchantRuntimes: Object.fromEntries(
					Object.entries(save.merchantRuntimes).map(([uid, runtime]) => [
						uid,
						{
							...runtime,
							stock: runtime.stock.filter((l) => content.items.has(l.itemId)),
						},
					]),
				),
				heardRumors: save.heardRumors,
				minutes: save.minutes,
				partyLight: save.partyLight ?? null,
				partyBuff: save.partyBuff ?? null,
				party: save.party.map(carried),
				innRosters: Object.fromEntries(
					Object.entries(save.innRosters).map(([uid, roster]) => [
						uid,
						roster.map(carried),
					]),
				),
				saveTitle: save.title,
				logs: [`> Loaded "${save.title}".`],
				latestLogCount: 1,
			})
			this.enterWorldMode()
			return undefined
		} catch (e) {
			console.error('Failed to load game:', e)
			return 'The game could not be loaded.'
		}
	}

	public enterCharacterCreationMode(): void {
		this.unbindWorldInput?.()
		useGameStore.getState().setScreen('CHARACTER_CREATION')
	}

	public enterCharacterSheetMode(
		id: string,
		context: CharacterSheetContext,
	): void {
		this.unbindWorldInput?.()
		useGameStore.getState().setInspectedCharacter(id, context)
		useGameStore.getState().setScreen('CHARACTER_SHEET')
	}

	public enterPartyRosterMode(): void {
		this.unbindWorldInput?.()
		useGameStore.getState().setScreen('PARTY_ROSTER')
	}

	public enterWorldMode(): void {
		const store = useGameStore.getState()
		store.setScreen('WORLD_MAP')

		combatEngine.cleanup()
		this.unbindWorldInput?.()

		this.unbindWorldInput = inputManager.registerHandler((key, event) => {
			if (useGameStore.getState().currentScreen !== 'WORLD_MAP') return false

			switch (key) {
				case 'ArrowUp':
					this.movePlayer(0, -1)
					return true
				case 'ArrowDown':
					this.movePlayer(0, 1)
					return true
				case 'ArrowLeft':
					this.movePlayer(-1, 0)
					return true
				case 'ArrowRight':
					this.movePlayer(1, 0)
					return true
				case 'q':
				case 'Q':
					// Save: asks for a title ([Game 41]).
					if (!this.canSave()) return false
					// Or the q is typed into the title field.
					event.preventDefault()
					useGameStore.getState().setSavePrompt({ step: 'title' })
					return true
				case 'x':
				case 'X':
					// Game Options: save, quit or load ([Game 45]).
					if (!this.canSave()) return false
					useGameStore.getState().setGameOptionsOpen(true)
					return true
				case 'e':
				case 'E':
					void this.enterPortal()
					return true
				case 'o':
				case 'O':
					// Open: asks for a direction ([Game 18]).
					if (!useGameStore.getState().currentZone) return false
					useGameStore.getState().setOpenPrompt({ step: 'direction' })
					return true
				case 'g':
				case 'G':
					// Get: asks for a direction, Space for the player's own cell.
					// Capital G gets every item on top of the stack ([Inventory 50]).
					if (!useGameStore.getState().currentZone) return false
					useGameStore
						.getState()
						.setGetPrompt({ step: 'direction', all: key === 'G' })
					return true
				case 't':
				case 'T':
					// Talk: asks for a direction, Space for the player's own cell
					// ([Game 25]).
					if (!useGameStore.getState().currentZone) return false
					useGameStore.getState().setTalkPrompt({ step: 'direction' })
					return true
				case 'l':
					// Look: asks for a direction ([Game 37]).
					if (!useGameStore.getState().currentZone) return false
					useGameStore.getState().setLookPrompt({ step: 'direction' })
					return true
				case 's':
					// Search: asks for a direction, Space for the player's own cell,
					// then who searches ([Game 38]).
					if (!useGameStore.getState().currentZone) return false
					useGameStore.getState().setSearchPrompt({ step: 'direction' })
					return true
				case 'u':
				case 'U':
					// Use an object: asks for a direction, then who uses it
					// ([Game 32]).
					if (!useGameStore.getState().currentZone) return false
					useGameStore.getState().setObjectUsePrompt({ step: 'direction' })
					return true
				case 'c':
				case 'C':
					// Cast: who, which spell, what level, on whom ([Spells 6]).
					if (!useGameStore.getState().currentZone) return false
					this.startCast()
					return true
				case 'm':
				case 'M':
					// Move: pick a thing, then which way to push it ([Game 31]).
					if (!useGameStore.getState().currentZone) return false
					useGameStore.getState().setMovePrompt({ step: 'direction' })
					return true
				case 'r':
				case 'R':
					// Rest: where the zone or a bed allows it ([Time 7]).
					if (!useGameStore.getState().currentZone) return false
					this.rest()
					return true
				case 'i':
				case 'I': {
					// First party member by order; cycling members comes later.
					const [first] = [...useGameStore.getState().party].sort(
						(a, b) => a.order - b.order,
					)
					if (!first) return false
					this.enterCharacterSheetMode(first.id, 'WORLD')
					return true
				}
				default:
					return false
			}
		})
	}

	public addCharacterToParty(id: string): void {
		const character = useCharacterCreationStore.getState().findCharacterById(id)
		if (!character) return
		const store = useGameStore.getState()
		const party = store.party
		if (party.find((p) => p.id === id)) return
		store.setParty([...party, character])
	}

	public async loadRegion(regionId: string): Promise<void> {
		useGameStore.setState({ isMapLoading: true })
		try {
			const [zone, dialogs] = await Promise.all([
				zoneLoaderService.loadByDisplayId(regionToZoneId(regionId)),
				dialogService.getDialogByRegionId(regionId),
			])
			useGameStore.getState().setCurrentZone(zone)
			useDialogStore.getState().setDialogs(dialogs)
		} catch (e) {
			console.error(e)
			throw e
		} finally {
			useGameStore.setState({ isMapLoading: false })
		}
	}

	/** A loot table rolled in the current zone (DATA-MODEL.md 10). */
	private rollLoot(tableId: string): PoolItem[] {
		const content = useContentStore.getState()
		return rollLootTable(tableId, {
			tables: content.lootTables,
			items: content.items,
			config: zoneLoaderService.configFor(useGameStore.getState().currentZone),
		})
	}

	/** The game state the interaction engine reads and changes, read fresh each call. */
	private interactionHost(): InteractionHost {
		const get = () => useGameStore.getState()
		return {
			log: (message) => get().addLog(message),
			// A global flag belongs to the whole game ([Interactions 30]).
			// Otherwise it is in the placement's own entry in the current zone's
			// flags ([Interactions 17]).
			getFlag: (placement, flag, flagType) =>
				flagType === 'GLOBAL'
					? get().globalFlags[flag]
					: get().zoneFlags[get().currentZone?._id ?? '']?.[
							flagEntryKey(placement)
						]?.[flag],
			setFlag: (placement, flag, flagType, value) => {
				if (flagType === 'GLOBAL') return get().setGlobalFlag(flag, value)
				const zoneId = get().currentZone?._id
				if (zoneId) get().setFlag(zoneId, flagEntryKey(placement), flag, value)
			},
			getRuns: (key) => get().interactionRuns[key] ?? 0,
			recordRun: (key) => get().recordRun(key),
			isBeaten: (uid) => !!get().beatenEncounters[uid],
			getPlacements: () => get().runtimePlacements,
			setPlacements: (placements) => get().setRuntimePlacements(placements),
			getParty: () => get().party,
			setParty: (party) => get().setParty(party),
			openGivePool: (pos, items) => get().setGivePool({ pos, items }),
			rollLoot: (tableId) => this.rollLoot(tableId),
			getDifficulty: () => zoneLoaderService.configFor(get().currentZone),
			rollRandomEncounter: () => {
				const zone = get().currentZone
				if (!zone || !zone.randomEncounters || zone.randomEncounters === 'none')
					return false
				const config = zoneLoaderService.difficultyConfig(zone)
				if (Math.random() < encounterChance('config', undefined, config)) {
					const encounter = combatEngine.generateEncounter(
						zone,
						undefined,
						'config',
					)
					if (encounter) {
						this.unbindWorldInput?.()
						get().setEncounter(encounter)
						combatEngine.enterCombat(() => this.enterWorldMode())
					}
				}
				return true
			},
			startEncounter: (
				groups,
				barrier,
				{ keepOnWin, stayOnFlee, fleeText, onWin },
			) => {
				const zone = get().currentZone
				const encounter = zone && combatEngine.buildSetEncounter(zone, groups)
				if (!encounter) return
				this.unbindWorldInput?.()
				get().setEncounter(encounter)
				combatEngine.enterCombat((outcome) => {
					// Winning marks the barrier beaten and clears it, unless it is
					// kept (a nest to search, DATA-MODEL.md 10). Fleeing rolls the
					// highest `removalChance` of its groups ([Combat 5]): on a
					// success the barrier leaves, otherwise it stays for another
					// try. A kept barrier is the monsters' home, so they never
					// wander off it: only a win clears the way to what it holds.
					const g = useGameStore.getState()
					const monsters = useContentStore.getState().monsters
					const chance = Math.max(
						0,
						...groups.map((grp) => monsters.get(grp.defId)?.removalChance ?? 0),
					)
					const leaves =
						outcome === 'fled' &&
						!keepOnWin &&
						!stayOnFlee &&
						Math.random() * 100 < chance
					if (outcome === 'won') {
						g.markBeaten(barrier.uid)
						onWin?.()
					}
					if ((outcome === 'won' && !keepOnWin) || leaves) {
						g.setRuntimePlacements(
							removePlacement(g.runtimePlacements, barrier.pos, barrier.uid),
						)
					}
					if (leaves) g.addLog('> The monsters give up and wander off.')
					else if (outcome === 'fled' && fleeText) g.addLog(`> ${fleeText}`)
					this.enterWorldMode()
				})
			},
		}
	}

	/**
	 * The open command, step two ([Game 18]): looks at the cell one step in a
	 * direction. Nothing that opens is a message; something that needs a
	 * HAS_ITEM check asks for a character first; anything else just runs.
	 */
	public openToward(dx: number, dy: number): void {
		const store = useGameStore.getState()
		const target = {
			x: store.playerPosition.x + dx,
			y: store.playerPosition.y + dy,
		}
		const defs = useContentStore.getState()
		const host = this.interactionHost()
		const need = this.interactiveEngine.requirementFor(
			'OPEN',
			target,
			defs,
			host,
		)
		if (need === 'character' || need === 'item') {
			store.setOpenPrompt({ step: 'character', pos: target })
			return
		}
		store.setOpenPrompt(null)
		store.passTime(1)
		if (need === 'none') {
			store.addLog('> There is nothing to open there.')
			return
		}
		this.interactiveEngine.trigger('OPEN', target, defs, host)
	}

	/** The open command, step three: the chosen party member (1-based, by order) opens the cell. */
	public openWith(pos: Position, partyNumber: number): void {
		const store = useGameStore.getState()
		const member = [...store.party].sort((a, b) => a.order - b.order)[
			partyNumber - 1
		]
		if (!member) return
		// A refused try costs a minute too ([Time 3]).
		store.passTime(1)
		// The dead and unconscious can't open ([Status 3]); the prompt stays
		// open for someone else.
		if (hasStatus(member, 'dead') || hasStatus(member, 'unconscious')) {
			const state = hasStatus(member, 'dead') ? 'dead' : 'unconscious'
			store.addLog(`> ${member.name} is ${state}!`)
			return
		}
		store.setOpenPrompt(null)
		this.interactiveEngine.trigger(
			'OPEN',
			pos,
			useContentStore.getState(),
			this.interactionHost(),
			member,
		)
	}

	/**
	 * The move command, step two ([Game 31]): looks at the cell one step in a
	 * direction (`0, 0` is the player's own cell). A thing the party can push
	 * asks which way; otherwise it says why not.
	 */
	public moveToward(dx: number, dy: number): void {
		const store = useGameStore.getState()
		const target = {
			x: store.playerPosition.x + dx,
			y: store.playerPosition.y + dy,
		}
		const defs = useContentStore.getState()
		const thing = thingToMove(
			store.runtimePlacements[cellKey(target.x, target.y)] ?? [],
			defs,
		)
		const problem = !thing
			? 'Move what?'
			: !canBeMoved(thing, defs)
				? "Can't move!"
				: placementWeight(thing, defs) > pushLimit(store.party)
					? 'Too heavy!'
					: undefined
		if (problem) {
			store.setMovePrompt(null)
			store.passTime(1)
			store.addLog(`> ${problem}`)
			return
		}
		store.setMovePrompt({ step: 'push', pos: target })
	}

	/**
	 * The move command, step three: pushes the thing on `pos` one cell. Only
	 * pushes, so it never goes onto the player's cell. It keeps its `uid` and
	 * contents, and no interaction fires.
	 */
	public pushThing(pos: Position, dx: number, dy: number): void {
		const store = useGameStore.getState()
		store.setMovePrompt(null)
		const zone = store.currentZone
		const defs = useContentStore.getState()
		const thing = thingToMove(
			store.runtimePlacements[cellKey(pos.x, pos.y)] ?? [],
			defs,
		)
		if (!zone || !thing) return
		store.passTime(1)
		const to = { x: pos.x + dx, y: pos.y + dy }
		const ontoPlayer =
			to.x === store.playerPosition.x && to.y === store.playerPosition.y
		if (ontoPlayer || !canPushOnto(zone, store.runtimePlacements, to, defs)) {
			store.addLog("> Can't move!")
			return
		}
		store.setRuntimePlacements(
			addPlacement(
				removePlacement(store.runtimePlacements, pos, thing.uid),
				to,
				thing,
			),
		)
		store.addLog(
			`> The party moves the ${lookupPlacementDef(defs, thing)?.name}.`,
		)
	}

	/**
	 * The rest command ([Time 7]), where the zone or a bed allows it. A bed
	 * rests straight away; anywhere else it takes food, so this asks which
	 * ([Time 12]). A refusal costs a minute like any other.
	 */
	public rest(): void {
		const store = useGameStore.getState()
		const zone = store.currentZone
		if (!zone) return
		const { x, y } = store.playerPosition
		const stack = store.runtimePlacements[cellKey(x, y)] ?? []
		const defs = useContentStore.getState()
		const onBed = isOnRestableBed(stack, defs)
		const problem = !canRestAt(zone, stack, defs)
			? "You can't rest here."
			: !onBed && partyFood(store.party, defs.items).length === 0
				? "You can't rest without food."
				: undefined
		if (problem) {
			store.passTime(1)
			store.addLog(`> ${problem}`)
			return
		}
		if (onBed) {
			this.completeRest()
			return
		}
		store.setRestPrompt({ step: 'food' })
	}

	/**
	 * The rest command away from a bed, step two ([Time 12]): the party eats one
	 * of the food at `index` in `partyFood`, then rests. An encounter can
	 * interrupt it ([Time 13]): only the hours up to then pass, nobody heals,
	 * the rest doesn't resume and the food is gone.
	 */
	public restWithFood(index: number): void {
		const store = useGameStore.getState()
		store.setRestPrompt(null)
		const zone = store.currentZone
		const defs = useContentStore.getState()
		const food = partyFood(store.party, defs.items)[index]
		if (!zone || !food) return
		store.setParty(
			store.party.map((c) =>
				c.id === food.memberId ? eatOne(c, food.uid) : c,
			),
		)
		store.addLog(`> The party eats ${food.memberName}'s ${food.itemName}.`)
		const { x, y } = store.playerPosition
		const tile = defs.tiles.get(zone.terrain[y][x]) as TileDef
		const interrupted = restInterruption(
			() => EncounterService.shouldTriggerEncounter(tile, zone),
			() => combatEngine.generateEncounter(zone, tile),
		)
		if (!interrupted) {
			this.completeRest()
			return
		}
		const { hour, encounter } = interrupted
		store.passTime(hour * 60)
		store.addLog(
			`> The party's rest is interrupted after ${hour} hour${hour > 1 ? 's' : ''}!`,
		)
		// Whoever fails the awaken roll starts the fight asleep ([Status 3]).
		const caught = fallAsleep(useGameStore.getState().party)
		store.setParty(caught)
		for (const c of caught) {
			if (hasStatus(c, 'asleep')) store.addLog(`> ${c.name} is still asleep!`)
		}
		this.unbindWorldInput?.()
		store.setEncounter(encounter)
		combatEngine.enterCombat(() => this.enterWorldMode())
	}

	/** An undisturbed rest: the full time passes and the party heals. */
	private completeRest(): void {
		const store = useGameStore.getState()
		store.passTime(REST_MINUTES)
		// Read again: passing time may have aged the party.
		store.setParty(restedParty(useGameStore.getState().party))
		store.addLog('> The party rests for 8 hours.')
	}

	/**
	 * The talk command, step two ([Game 25]): looks at the cell one step in a
	 * direction (`0, 0` is the player's own cell). Only an object with a TALK
	 * interaction answers; anything else is a joke. No character is chosen, so
	 * HAS_ITEM and TAKE_ITEM search the whole party.
	 */
	public talkToward(dx: number, dy: number): void {
		const store = useGameStore.getState()
		store.setTalkPrompt(null)
		store.passTime(1)
		const target = {
			x: store.playerPosition.x + dx,
			y: store.playerPosition.y + dy,
		}
		const stack = store.runtimePlacements[cellKey(target.x, target.y)]
		const top = stack?.[stack.length - 1]
		const defs = useContentStore.getState()
		const host = this.interactionHost()
		// A merchant opens its trade menu ([Merchants 6]).
		if (top?.defKind === 'merchant') {
			tradeEngine.open(top)
			return
		}
		if (
			top?.defKind !== 'object' ||
			this.interactiveEngine.requirementFor('TALK', target, defs, host) ===
				'none'
		) {
			store.addLog('> Who are you trying to talk to?')
			return
		}
		this.interactiveEngine.trigger('TALK', target, defs, host)
	}

	/**
	 * The look command, step two ([Game 37]): describes the cell one step in a
	 * direction. The four cells beside the party are always lit.
	 */
	public lookToward(dx: number, dy: number): void {
		const store = useGameStore.getState()
		store.setLookPrompt(null)
		store.passTime(1)
		if (!store.currentZone) return
		const target = {
			x: store.playerPosition.x + dx,
			y: store.playerPosition.y + dy,
		}
		const defs = useContentStore.getState()
		const seen = lookAt(
			store.currentZone,
			store.runtimePlacements,
			defs,
			defs.monsters,
			target,
		)
		store.addLog(`> ${seen}`)
	}

	/**
	 * The search command, step two ([Game 38]): looks at the cell one step in a
	 * direction (`0, 0` is the player's own cell). Only an object, space or
	 * portal on top can be searched, and a character is asked for whether or not
	 * it hides anything. An invisible one with nothing to find reads as the empty
	 * ground it looks like.
	 */
	public searchToward(dx: number, dy: number): void {
		const store = useGameStore.getState()
		const target = {
			x: store.playerPosition.x + dx,
			y: store.playerPosition.y + dy,
		}
		const stack = store.runtimePlacements[cellKey(target.x, target.y)]
		const top = stack?.[stack.length - 1]
		const defs = useContentStore.getState()
		const def =
			top?.defKind === 'object' || top?.defKind === 'portal'
				? lookupPlacementDef(defs, top)
				: undefined
		const isUnseen =
			def?.kind === 'object' &&
			def.isInvisible &&
			this.interactiveEngine.requirementFor(
				'SEARCH',
				target,
				defs,
				this.interactionHost(),
			) === 'none'
		if (!def || isUnseen) {
			store.setSearchPrompt(null)
			store.passTime(1)
			store.addLog('> Search what?')
			return
		}
		store.setSearchPrompt({ step: 'character', pos: target })
	}

	/**
	 * The search command, step three: the chosen party member (1-based, by order)
	 * searches the cell.
	 */
	public searchWith(pos: Position, partyNumber: number): void {
		const store = useGameStore.getState()
		const chosen = [...store.party].sort((a, b) => a.order - b.order)[
			partyNumber - 1
		]
		if (!chosen) return
		// A refused try costs a minute too ([Time 3]).
		store.passTime(1)
		const member = useGameStore
			.getState()
			.party.find((c) => c.id === chosen.id)!
		// As with open, the dead and unconscious can't ([Status 3]); the prompt
		// stays open for someone else.
		if (hasStatus(member, 'dead') || hasStatus(member, 'unconscious')) {
			const state = hasStatus(member, 'dead') ? 'dead' : 'unconscious'
			store.addLog(`> ${member.name} is ${state}!`)
			return
		}
		store.setSearchPrompt(null)
		const found = this.interactiveEngine.trigger(
			'SEARCH',
			pos,
			useContentStore.getState(),
			this.interactionHost(),
			member,
		)
		if (!found) store.addLog(`> ${member.name} finds nothing.`)
	}

	/**
	 * The use command, step two ([Game 32]): looks at the cell one step in a
	 * direction. Only an object, space or portal on top with a use that can still
	 * run asks for a character.
	 */
	public objectUseToward(dx: number, dy: number): void {
		const store = useGameStore.getState()
		const target = {
			x: store.playerPosition.x + dx,
			y: store.playerPosition.y + dy,
		}
		const stack = store.runtimePlacements[cellKey(target.x, target.y)]
		const top = stack?.[stack.length - 1]
		const isUsable =
			(top?.defKind === 'object' || top?.defKind === 'portal') &&
			this.interactiveEngine.requirementFor(
				'USE',
				target,
				useContentStore.getState(),
				this.interactionHost(),
			) !== 'none'
		if (!isUsable) {
			store.setObjectUsePrompt(null)
			store.passTime(1)
			store.addLog('> Use what?')
			return
		}
		store.setObjectUsePrompt({ step: 'character', pos: target })
	}

	/**
	 * The use command, step three: the chosen party member (1-based, by order).
	 * When the object checks for an item they pick one next; otherwise it is used
	 * at once.
	 */
	public objectUseBy(pos: Position, partyNumber: number): void {
		const store = useGameStore.getState()
		const chosen = [...store.party].sort((a, b) => a.order - b.order)[
			partyNumber - 1
		]
		if (!chosen) return
		// The dead and unconscious can't ([Status 3]). A refused try costs a
		// minute ([Time 3]) and the prompt stays open for someone else.
		if (hasStatus(chosen, 'dead') || hasStatus(chosen, 'unconscious')) {
			const state = hasStatus(chosen, 'dead') ? 'dead' : 'unconscious'
			store.passTime(1)
			store.addLog(`> ${chosen.name} is ${state}!`)
			return
		}
		const defs = useContentStore.getState()
		const requirement = this.interactiveEngine.requirementFor(
			'USE',
			pos,
			defs,
			this.interactionHost(),
		)
		if (requirement === 'item') {
			if (!chosen.inventory?.length) {
				store.addLog(`> ${chosen.name} carries nothing.`)
				return
			}
			store.setObjectUsePrompt({ step: 'item', pos, characterId: chosen.id })
			return
		}
		store.setObjectUsePrompt(null)
		store.passTime(1)
		const member = useGameStore
			.getState()
			.party.find((c) => c.id === chosen.id)!
		this.interactiveEngine.trigger(
			'USE',
			pos,
			defs,
			this.interactionHost(),
			member,
		)
	}

	/** The use command, step four: the item they use on it, an inventory entry. */
	public objectUseItem(pos: Position, characterId: string, uid: string): void {
		const store = useGameStore.getState()
		store.setObjectUsePrompt(null)
		store.passTime(1)
		// Read after the minute, which may have burnt a light out.
		const member = useGameStore
			.getState()
			.party.find((c) => c.id === characterId)
		const entry = member?.inventory?.find((e) => e.uid === uid)
		if (!member || !entry) {
			store.addLog('> Cannot use item on this!')
			return
		}
		this.interactiveEngine.trigger(
			'USE',
			pos,
			useContentStore.getState(),
			this.interactionHost(),
			member,
			entry.itemId,
		)
	}

	/** Who can cast now, with the party number (by order) that picks them. */
	public casters(): { number: number; character: PlayerCharacter }[] {
		const { classes } = useContentStore.getState()
		return [...useGameStore.getState().party]
			.sort((a, b) => a.order - b.order)
			.map((character, i) => ({ number: i + 1, character }))
			.filter(({ character }) => !isDown(character))
			.filter(({ character }) => canCast(classes, character))
	}

	/** The cast command, step one ([Spells 6]). */
	private startCast(): void {
		const store = useGameStore.getState()
		if (this.casters().length === 0) {
			store.addLog('> Nobody can cast.')
			return
		}
		store.setCastPrompt({ step: 'caster' })
	}

	/**
	 * The later steps of casting, each picked by number. Only the cast itself
	 * costs a minute; a refused choice leaves the prompt where it was.
	 */
	public castChoose(choice: number): void {
		const store = useGameStore.getState()
		const prompt = store.castPrompt
		if (!prompt) return

		if (prompt.step === 'caster') {
			const picked = this.casters().find((c) => c.number === choice)
			if (!picked) return
			const { id, name } = picked.character
			if (combatEngine.castableSpells(picked.character).length === 0) {
				store.addLog(`> ${name} has no spell to cast.`)
				return
			}
			store.setCastPrompt({ step: 'spell', casterId: id })
			return
		}

		const caster = store.party.find((c) => c.id === prompt.casterId)
		if (!caster) return
		const { spells, classes, spellEffects, spellEffectTypes } =
			useContentStore.getState()

		if (prompt.step === 'spell') {
			const spell = combatEngine.castableSpells(caster)[choice - 1]
			if (!spell) return
			if (maxCastLevel(classes, caster, spell) < 1) {
				store.addLog(`> ${caster.name} lacks the spell points.`)
				return
			}
			store.setCastPrompt({
				step: 'level',
				casterId: caster.id,
				spellId: spell._id,
			})
			return
		}

		const spell = spells.get(prompt.spellId)
		if (!spell) return

		if (prompt.step === 'level') {
			if (choice < 1 || choice > maxCastLevel(classes, caster, spell)) return
			const content = { effects: spellEffects, effectTypes: spellEffectTypes }
			if (isPartySpell(spell, content)) {
				this.castOnMap({ casterId: caster.id, spell, level: choice })
				return
			}
			store.setCastPrompt({ ...prompt, step: 'target', level: choice })
			return
		}

		const target = [...store.party].sort((a, b) => a.order - b.order)[
			choice - 1
		]
		if (!target) return
		if (hasStatus(target, 'dead')) {
			store.addLog(`> ${target.name} is dead.`)
			return
		}
		this.castOnMap({
			casterId: caster.id,
			targetId: target.id,
			spell,
			level: prompt.level,
		})
	}

	private castOnMap(cast: Cast): void {
		const store = useGameStore.getState()
		const { spellEffects, spellEffectTypes } = useContentStore.getState()
		store.setCastPrompt(null)
		store.passTime(1)
		// Read after the minute, which may have changed the party.
		const { party, messages, light, buff } = castSpell(
			useGameStore.getState().party,
			cast,
			{ effects: spellEffects, effectTypes: spellEffectTypes },
		)
		store.setParty(party)
		if (light) useGameStore.setState({ partyLight: light })
		if (buff) useGameStore.setState({ partyBuff: buff })
		for (const m of messages) store.addLog(`> ${m}`)
	}

	/**
	 * The item the get command would take from a cell: the top placement, if it
	 * is an item, weapon or armor. Anything buried under an object stays put.
	 */
	private itemOnTop(pos: Position) {
		const stack =
			useGameStore.getState().runtimePlacements[cellKey(pos.x, pos.y)]
		const top = stack?.[stack.length - 1]
		if (!top || !['item', 'weapon', 'armor'].includes(top.defKind)) return
		const def = useContentStore.getState().items.get(top.defId)
		return def ? { placement: top, def } : undefined
	}

	/**
	 * The get command, step two ([Game ?]): looks at the cell one step in a
	 * direction (`0, 0` is the player's own cell). An item on top asks for a
	 * character; anything else is "Nothing there!".
	 */
	public getToward(dx: number, dy: number): void {
		const store = useGameStore.getState()
		const target = {
			x: store.playerPosition.x + dx,
			y: store.playerPosition.y + dy,
		}
		const found = this.itemOnTop(target)
		if (!found) {
			store.setGetPrompt(null)
			store.passTime(1)
			store.addLog('> Nothing there!')
			return
		}
		const all = store.getPrompt?.all
		// An inventory entry can't hold contents yet, so a loaded container
		// would lose them. Taking one is its own feature. Get all passes over it.
		if (!all && found.placement.contents?.length) {
			store.setGetPrompt(null)
			store.passTime(1)
			store.addLog(`> ${found.def.name} is too full to pick up yet.`)
			return
		}
		store.setGetPrompt({ step: 'character', pos: target, all })
	}

	/**
	 * The get command, step three: the chosen party member (1-based, by order)
	 * takes the whole pile if it fits. Too heavy keeps the prompt open so
	 * another character can try; anything else closes it.
	 */
	public getWith(pos: Position, partyNumber: number): void {
		const store = useGameStore.getState()
		if (store.getPrompt?.all) {
			this.getAllWith(pos, partyNumber)
			return
		}
		const member = [...store.party].sort((a, b) => a.order - b.order)[
			partyNumber - 1
		]
		const found = this.itemOnTop(pos)
		if (!member || !found) {
			store.setGetPrompt(null)
			return
		}
		// Each try costs a minute, a "Too heavy!" one too ([Time 3]).
		store.passTime(1)
		const { party } = useGameStore.getState()
		const holder = party.find((c) => c.id === member.id)!
		const { placement, def } = found
		const quantity = placement.quantity ?? 1
		const items = useContentStore.getState().items
		// A set qualifier is kept; a missing one is rolled now, once ([Game 24]).
		const qualifiers = completeQualifiers(
			def,
			placement.qualifiers,
			zoneLoaderService.configFor(store.currentZone),
		)
		const received = receiveItem(
			holder,
			placement.defId,
			def,
			quantity,
			items,
			qualifiers,
		)
		if (!received) {
			store.addLog('> Too heavy!')
			return
		}
		store.setParty(party.map((c) => (c.id === member.id ? received : c)))
		store.setRuntimePlacements(
			removePlacement(store.runtimePlacements, pos, placement.uid),
		)
		store.setGetPrompt(null)
		store.addLog(
			`> ${member.name} takes ${qualifiedName(def.name, qualifiers)}${quantity > 1 ? ` x${quantity}` : ''}.`,
		)
	}

	/**
	 * Get all, step three ([Inventory 50]): the chosen party member takes, top
	 * first, every item on top of the stack that they can carry. What is too
	 * heavy stays, and lighter items below it are still taken. If they can take
	 * none for weight, the prompt stays open for another character.
	 */
	private getAllWith(pos: Position, partyNumber: number): void {
		const store = useGameStore.getState()
		const chosen = [...store.party].sort((a, b) => a.order - b.order)[
			partyNumber - 1
		]
		if (!chosen) {
			store.setGetPrompt(null)
			return
		}
		store.passTime(1)
		const { party } = useGameStore.getState()
		let member = party.find((c) => c.id === chosen.id)!
		const items = useContentStore.getState().items
		const config = zoneLoaderService.configFor(store.currentZone)
		let placements = store.runtimePlacements
		const taken: string[] = []
		const tooHeavy: string[] = []
		const tooFull: string[] = []
		for (const placement of itemRun(placements[cellKey(pos.x, pos.y)] ?? [])) {
			const def = items.get(placement.defId)
			if (!def) continue
			if (placement.contents?.length) {
				tooFull.push(def.name)
				continue
			}
			const quantity = placement.quantity ?? 1
			const qualifiers = completeQualifiers(def, placement.qualifiers, config)
			const received = receiveItem(
				member,
				placement.defId,
				def,
				quantity,
				items,
				qualifiers,
			)
			if (!received) {
				tooHeavy.push(def.name)
				continue
			}
			member = received
			placements = removePlacement(placements, pos, placement.uid)
			taken.push(
				`${qualifiedName(def.name, qualifiers)}${quantity > 1 ? ` x${quantity}` : ''}`,
			)
		}
		if (taken.length === 0 && tooHeavy.length > 0) {
			store.addLog('> Too heavy!')
			return
		}
		const receiver = member
		store.setParty(party.map((c) => (c.id === receiver.id ? receiver : c)))
		store.setRuntimePlacements(placements)
		store.setGetPrompt(null)
		if (taken.length > 0) {
			store.addLog(`> ${receiver.name} takes ${taken.join(', ')}.`)
		}
		if (tooHeavy.length > 0) {
			store.addLog(`> Too heavy for ${receiver.name}: ${tooHeavy.join(', ')}.`)
		}
		for (const name of tooFull) {
			store.addLog(`> ${name} is too full to pick up yet.`)
		}
	}

	/**
	 * Gives the whole pile on line `index` of the give pool to the party member
	 * in position `partyNumber` (1-based, by order), after the weight check
	 * ([Game 17]). The pool closes by itself when it is empty.
	 */
	public giveFromPool(
		index: number,
		partyNumber: number,
	): 'given' | 'too_heavy' | 'invalid' {
		const store = useGameStore.getState()
		const pool = store.givePool
		const line = pool?.items[index]
		const member = [...store.party].sort((a, b) => a.order - b.order)[
			partyNumber - 1
		]
		const items = useContentStore.getState().items
		const def = line ? items.get(line.itemId) : undefined
		if (!pool || !line || !member || !def) return 'invalid'

		const received = receiveItem(
			member,
			line.itemId,
			def,
			line.quantity,
			items,
			line.qualifiers,
		)
		if (!received) return 'too_heavy'

		store.setParty(store.party.map((c) => (c.id === member.id ? received : c)))
		store.addLog(
			`> ${member.name} takes ${qualifiedName(def.name, line.qualifiers)}${line.quantity > 1 ? ` x${line.quantity}` : ''}.`,
		)
		const rest = pool.items.filter((_, i) => i !== index)
		store.setGivePool(rest.length > 0 ? { ...pool, items: rest } : null)
		return 'given'
	}

	/**
	 * Take all ([Inventory 52]): the party member in position `partyNumber`
	 * takes, in order, every line of the give pool that they can carry. What is
	 * too heavy stays in the menu, and lighter lines after it are still taken.
	 * Returns how many lines were taken and the names of the ones left, or null
	 * when there is nothing to do.
	 */
	public giveAllFromPool(
		partyNumber: number,
	): { taken: number; tooHeavy: string[] } | null {
		const store = useGameStore.getState()
		const pool = store.givePool
		let member = [...store.party].sort((a, b) => a.order - b.order)[
			partyNumber - 1
		]
		if (!pool || !member) return null
		const items = useContentStore.getState().items
		const taken: string[] = []
		const rest: typeof pool.items = []
		const tooHeavy: string[] = []
		for (const line of pool.items) {
			const def = items.get(line.itemId)
			if (!def) {
				rest.push(line)
				continue
			}
			const name = qualifiedName(def.name, line.qualifiers)
			const received = receiveItem(
				member,
				line.itemId,
				def,
				line.quantity,
				items,
				line.qualifiers,
			)
			if (!received) {
				rest.push(line)
				tooHeavy.push(name)
				continue
			}
			member = received
			taken.push(`${name}${line.quantity > 1 ? ` x${line.quantity}` : ''}`)
		}
		const receiver = member
		if (taken.length > 0) {
			store.setParty(
				store.party.map((c) => (c.id === receiver.id ? receiver : c)),
			)
			store.addLog(`> ${receiver.name} takes ${taken.join(', ')}.`)
			store.setGivePool(rest.length > 0 ? { ...pool, items: rest } : null)
		}
		if (tooHeavy.length > 0) {
			store.addLog(`> Too heavy for ${receiver.name}: ${tooHeavy.join(', ')}.`)
		}
		return { taken: taken.length, tooHeavy }
	}

	/**
	 * Moves a whole inventory entry from one party member to the one in
	 * position `partyNumber` (1-based, by order), after the weight check on the
	 * receiver. Stackables merge into the receiver's piles ([Inventory 21]).
	 */
	public tradeItem(
		fromId: string,
		uid: string,
		partyNumber: number,
	): 'traded' | 'too_heavy' | 'equipped' | 'invalid' {
		const store = useGameStore.getState()
		const to = [...store.party].sort((a, b) => a.order - b.order)[
			partyNumber - 1
		]
		const from = store.party.find((c) => c.id === fromId)
		const entry = from?.inventory?.find((e) => e.uid === uid)
		const items = useContentStore.getState().items
		const def = entry ? items.get(entry.itemId) : undefined
		if (!from || !to || !entry || !def || from.id === to.id) return 'invalid'

		// An equipped piece has to be unequipped first.
		if (slotOf(from, uid)) return 'equipped'

		const quantity = entry.quantity ?? 1
		if (!fitsInInventory(to, def, quantity, items)) return 'too_heavy'

		store.setParty(
			store.party.map((c) => {
				if (c.id === from.id) return removeFromInventory(c, uid)
				if (c.id !== to.id) return c
				// A lit or part-used entry moves as it is, keeping its state
				// ([Game 36]); anything else joins the receiver's piles.
				// So does an empty quiver: there is nothing to add to a pile.
				return entry.light || entry.usesSpent || quantity === 0
					? { ...c, inventory: [...(c.inventory ?? []), entry] }
					: addToInventory(c, entry.itemId, def, quantity, entry.qualifiers)
			}),
		)
		store.addLog(
			`> ${from.name} gives ${qualifiedName(def.name, entry.qualifiers)}${quantity > 1 ? ` x${quantity}` : ''} to ${to.name}.`,
		)
		return 'traded'
	}

	/**
	 * The use command, step one ([Game 33]): the use that would run for an
	 * entry in a character's pack, or why none can. A refused try costs a
	 * minute and is logged; picking one costs nothing until it is finished.
	 */
	public startUse(
		userId: string,
		uid?: string,
	): { refused: string } | { use?: Interaction } {
		const store = useGameStore.getState()
		const user = store.party.find((c) => c.id === userId)
		if (!user) return {}
		const refuse = (message: string) => {
			store.passTime(1)
			store.addLog(`> ${message}`)
			return { refused: message }
		}
		if (hasStatus(user, 'dead')) return refuse(`${user.name} is dead!`)
		if (hasStatus(user, 'unconscious')) {
			return refuse(`${user.name} is unconscious!`)
		}
		// With no entry, only the character is checked.
		if (!uid) return {}

		const items = useContentStore.getState().items
		const entry = user.inventory?.find((e) => e.uid === uid)
		const def = items.get(entry?.itemId ?? '')
		const uses = usesOf(def).filter(
			(i) => !isExhausted(i, store.interactionRuns[`${uid}:${i.id}`] ?? 0),
		)
		if (uses.length === 0) return refuse("That can't be used.")
		const { run, failed } = resolveInteraction(uses, (c) =>
			checkUseCondition(c, user),
		)
		if (!run) {
			return refuse(failureMessage(failed, def) ?? 'Nothing happens.')
		}
		if (
			nextUseChoice(run, {}) === 'light' &&
			refillableLights(user, items).length === 0
		) {
			return refuse('There is nothing to refill.')
		}
		return { use: run }
	}

	/**
	 * The use command, once everything is chosen: a minute passes and the use
	 * runs. Says whether anything happened.
	 */
	public finishUse(
		userId: string,
		uid: string,
		use: Interaction,
		choices: UseChoices,
	): boolean {
		useGameStore.getState().passTime(1)
		// Read after the clock: passing time may have changed the party.
		const store = useGameStore.getState()
		const result = runUse(
			store.party,
			userId,
			uid,
			use,
			choices,
			useContentStore.getState().items,
			useContentStore.getState().classes,
		)
		store.setParty(result.party)
		if (result.used) store.recordRun(`${uid}:${use.id}`)
		for (const message of result.messages) store.addLog(`> ${message}`)
		return result.used
	}

	/**
	 * Moves an amount of one currency from a party member to the one in
	 * position `partyNumber` (1-based, by order) ([Currency 11]). False when
	 * the amount isn't 1 up to what the giver holds.
	 */
	public giveCurrency(
		fromId: string,
		partyNumber: number,
		currency: Currency,
		amount: number,
	): boolean {
		const store = useGameStore.getState()
		const to = [...store.party].sort((a, b) => a.order - b.order)[
			partyNumber - 1
		]
		const from = store.party.find((c) => c.id === fromId)
		if (!from || !to || from.id === to.id) return false
		const held = from.currency?.[currency] ?? 0
		if (!Number.isInteger(amount) || amount < 1 || amount > held) return false

		store.setParty(
			store.party.map((c) => {
				if (c.id === from.id) return addCurrency(c, currency, -amount)
				if (c.id === to.id) return addCurrency(c, currency, amount)
				return c
			}),
		)
		store.addLog(`> ${from.name} gives ${amount} ${currency} to ${to.name}.`)
		return true
	}

	/**
	 * Gathers the whole party's currency onto one member ([Currency 11]).
	 * False when no one else holds any.
	 */
	public poolCurrency(characterId: string): boolean {
		const store = useGameStore.getState()
		const character = store.party.find((c) => c.id === characterId)
		const others = store.party.filter((c) => c.id !== characterId)
		if (!character || !others.some((c) => heldCurrencies(c).length > 0)) {
			return false
		}
		store.setParty(gatherCurrency(store.party, characterId))
		store.addLog(`> ${character.name} gathers the party's currency.`)
		return true
	}

	/** Makes skill raises permanent ([Classes 19]). There is no undoing it. */
	public raiseSkills(characterId: string, raises: SkillRaises): boolean {
		const store = useGameStore.getState()
		const character = store.party.find((c) => c.id === characterId)
		const { skills, classes } = useContentStore.getState()
		const raised =
			character && withRaisedSkills(character, raises, skills, classes)
		if (!raised) return false
		store.setParty(store.party.map((c) => (c.id === raised.id ? raised : c)))
		store.addLog(`> ${raised.name} improves their skills.`)
		return true
	}

	/**
	 * Can this entry be dropped? A quest item never can ([Inventory 22]); the
	 * check reads the def's flag, as [Inventory 18] leans.
	 */
	public canDrop(
		characterId: string,
		uid: string,
	): 'ok' | 'quest_item' | 'invalid' {
		const entry = useGameStore
			.getState()
			.party.find((c) => c.id === characterId)
			?.inventory?.find((e) => e.uid === uid)
		const def = entry
			? useContentStore.getState().items.get(entry.itemId)
			: undefined
		if (!entry || !def) return 'invalid'
		return def.isQuestItem ? 'quest_item' : 'ok'
	}

	/** Removes a whole entry from the game (it does not land on the map). */
	public dropItem(
		characterId: string,
		uid: string,
	): 'dropped' | 'quest_item' | 'invalid' {
		const check = this.canDrop(characterId, uid)
		if (check !== 'ok') return check
		const store = useGameStore.getState()
		const character = store.party.find((c) => c.id === characterId)
		const entry = character?.inventory?.find((e) => e.uid === uid)
		if (!character || !entry) return 'invalid'
		const def = useContentStore.getState().items.get(entry.itemId)

		store.setParty(
			store.party.map((c) =>
				c.id === characterId ? removeFromInventory(c, uid) : c,
			),
		)
		store.addLog(
			`> ${character.name} drops ${def ? qualifiedName(def.name, entry.qualifiers) : 'an item'}${entry.quantity && entry.quantity > 1 ? ` x${entry.quantity}` : ''}.`,
		)
		return 'dropped'
	}

	/**
	 * Equips a weapon or armor entry ([Inventory 40], [Inventory 41]). Returns
	 * why it can't be, or null when it was.
	 */
	public equipItem(characterId: string, uid: string): string | null {
		const store = useGameStore.getState()
		const character = store.party.find((c) => c.id === characterId)
		if (!character) return 'No such character.'
		const items = useContentStore.getState().items
		const result = equip(character, uid, items)
		if ('problem' in result) return result.problem
		store.setParty(
			store.party.map((c) => (c.id === characterId ? result.character : c)),
		)
		const entry = character.inventory?.find((e) => e.uid === uid)
		store.addLog(
			`> ${character.name} equips ${entryName(items.get(entry?.itemId ?? '')?.name, entry?.qualifiers)}.`,
		)
		return null
	}

	/** Takes a piece off. No checks; an entry that isn't equipped does nothing. */
	public unequipItem(characterId: string, uid: string): boolean {
		const store = useGameStore.getState()
		const character = store.party.find((c) => c.id === characterId)
		if (!character || !slotOf(character, uid)) return false
		const entry = character.inventory?.find((e) => e.uid === uid)
		const items = useContentStore.getState().items
		store.setParty(
			store.party.map((c) =>
				c.id === characterId ? unequip(c, uid, items) : c,
			),
		)
		store.addLog(
			`> ${character.name} takes off ${entryName(items.get(entry?.itemId ?? '')?.name, entry?.qualifiers)}.`,
		)
		return true
	}

	/**
	 * Leaves the give menu. What was not handed out goes on top of the cell's
	 * stack, in the order it was listed ([Game 17]).
	 */
	public closeGivePool(): void {
		const store = useGameStore.getState()
		const pool = store.givePool
		if (!pool) return
		const items = useContentStore.getState().items
		let placements = store.runtimePlacements
		for (const line of pool.items) {
			const def = items.get(line.itemId)
			if (!def) continue
			// Only a def that stacks keeps a quantity; the rest is one each.
			const piles = def.maxQuantity === undefined ? line.quantity : 1
			for (let i = 0; i < piles; i++) {
				placements = addPlacement(placements, pool.pos, {
					uid: crypto.randomUUID(),
					defKind: def.kind,
					defId: line.itemId,
					...(def.maxQuantity !== undefined && { quantity: line.quantity }),
					...(line.qualifiers && { qualifiers: line.qualifiers }),
				})
			}
		}
		store.setRuntimePlacements(placements)
		store.setGivePool(null)
	}

	/**
	 * Takes the portal under the player to its destination (DATA-MODEL 1.3):
	 * entering is an explicit key press, not a step. A portal with no
	 * destination is simply unconnected.
	 */
	private async enterPortal(): Promise<void> {
		const store = useGameStore.getState()
		if (!store.currentZone || store.isMapLoading) return

		const portal = findPortalAt(store.runtimePlacements, store.playerPosition)
		if (!portal) {
			store.addLog('> There is nothing to enter here.')
			return
		}
		// A gated portal stays shut until its conditions pass, whether or not it
		// leads anywhere yet.
		const passes = this.interactiveEngine.passesEntry(
			portal,
			store.playerPosition,
			useContentStore.getState(),
			this.interactionHost(),
		)
		if (!passes) return

		const { destination } = portal
		if (!destination) {
			store.addLog('> This leads nowhere yet.')
			return
		}

		// `{ back: true }` returns to where the last portal was entered from.
		let target: { zoneId: string; pos?: Position }
		const isBack = 'back' in destination
		if (isBack) {
			const entry = store.entryStack.at(-1)
			if (!entry) {
				store.addLog('> This leads nowhere yet.')
				return
			}
			target = entry
		} else {
			target = destination
		}
		const leftFrom = {
			zoneId: store.currentZone._id,
			pos: store.playerPosition,
		}

		useGameStore.setState({ isMapLoading: true })
		try {
			const zone = await zoneLoaderService.loadById(target.zoneId)
			const game = useGameStore.getState()
			if (isBack) game.popEntry()
			else game.pushEntry(leftFrom)
			game.setCurrentZone(zone)
			const arrival =
				target.pos ?? zone.startingPosition ?? DEFAULT_STARTING_POSITION
			game.setPlayerPosition(arrival)
			game.addLog(`> You ${isBack ? 'return to' : 'enter'} ${zone.name}.`)
			// Arriving on a cell runs its WALK, like stepping onto it.
			this.interactiveEngine.trigger(
				'WALK',
				arrival,
				useContentStore.getState(),
				this.interactionHost(),
			)
		} catch (e) {
			console.error(e)
			useGameStore.getState().addLog('> The way is blocked.')
		} finally {
			useGameStore.setState({ isMapLoading: false })
		}
	}

	private movePlayer(dx: number, dy: number): void {
		const store = useGameStore.getState()
		if (!store.currentZone || store.isMapLoading) return
		// A move costs a minute, a bump into a wall too ([Time 3]).
		store.passTime(1)

		const nextX = store.playerPosition.x + dx
		const nextY = store.playerPosition.y + dy
		console.log(`trying to move to ${nextX}, ${nextY}`)

		const res = this.interactiveEngine.evaluateMove(
			store.playerPosition,
			dx,
			dy,
			store.currentZone,
			store.runtimePlacements,
			useContentStore.getState(),
		)
		const target = { x: nextX, y: nextY }
		const defs = useContentStore.getState()
		if (!res.canMove) {
			// Bumping a solid thing runs its BUMP_INTERACT; with none, say why.
			const handled = this.interactiveEngine.trigger(
				'BUMP_INTERACT',
				target,
				defs,
				this.interactionHost(),
			)
			if (!handled && res.blockReason) store.addLog(`> ${res.blockReason}`)
			return
		}
		store.setPlayerPosition(res.nextPos)

		if (res.targetTile) {
			store.addLog(
				`> Moved to ${res.targetTile.name} (${res.nextPos.x}, ${res.nextPos.y}).`,
			)
		}
		const before = useGameStore.getState().encounter
		this.interactiveEngine.trigger('WALK', target, defs, this.interactionHost())
		// A fight the space started must not be replaced by a random one.
		if (useGameStore.getState().encounter !== before) return

		const portal = findPortalAt(
			useGameStore.getState().runtimePlacements,
			target,
		)
		if (portal) {
			const name = lookupPlacementDef(defs, portal)?.name ?? 'portal'
			store.addLog(`> Press E to enter the ${name}.`)
		}

		if (
			EncounterService.shouldTriggerEncounter(
				res.targetTile as TileDef,
				store.currentZone,
			)
		) {
			const encounter = combatEngine.generateEncounter(
				store.currentZone,
				res.targetTile as TileDef,
			)
			if (encounter) {
				this.unbindWorldInput?.()
				store.setEncounter(encounter)
				combatEngine.enterCombat(() => this.enterWorldMode())
			}
		}
	}

	public removeCharacterFromParty(id: string): void {
		const store = useGameStore.getState()
		const party = store.party
		const character = party.find((p) => p.id === id)
		if (!character) return
		store.setParty(party.filter((p) => p.id !== id))
	}

	public async triggerCutScene(regionId: string, key: string): Promise<void> {
		try {
			await this.loadRegion(regionId)
			const seq = useDialogStore.getState().getSequence(key)
			if (!seq) {
				console.error(`Dialog key "${key}" not found!`)
				return
			}
			useDialogStore.getState().setActiveSequence(seq)
			useGameStore.getState().setScreen('CUT_SCENE')
		} catch (e) {
			console.error(e)
		}
	}

	protected update(_deltaTime: number): void {
		this.gameTime += _deltaTime
	}

	public override shutdown(): void {
		super.shutdown()
		this.unbindWorldInput?.()
		combatEngine.cleanup()
		inputManager.detachListeners()
	}
}

let instance: GameEngine | null = null
export const getGameEngine = (): GameEngine => {
	if (!instance) instance = new GameEngine()
	return instance
}
