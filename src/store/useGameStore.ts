import { create } from 'zustand'
import { yearsBetween } from '@/utils/time'
import { burnLights } from '@/utils/lights'
import { useContentStore } from '@/store/useContentStore'
import type {
	ActiveEncounter,
	CharacterSheetContext,
	CombatGains,
	CombatPhase,
	GameScreen,
	GetPrompt,
	GivePool,
	MovePrompt,
	RestPrompt,
	OpenPrompt,
	TalkPrompt,
	LookPrompt,
	MerchantRuntime,
	TradeSession,
	SearchPrompt,
	ObjectUsePrompt,
	CastPrompt,
	PlanningSubPhase,
	PlayerCharacter,
	Position,
	PartyBuff,
	PartyLight,
	PendingCast,
	QueuedAction,
	FlagValue,
	SavePrompt,
} from '@/types'
import type { CellKey, Placement, Zone } from '@shared/types'
import type { StoredDoc } from '@/services/ContentSource'

/** How many event log messages are kept (newest first). */
const MAX_LOG_MESSAGES = 100

interface GameState {
	activeCharacter: number | 0
	actionQueue: QueuedAction[]
	combatPhase: CombatPhase | null
	/** Set when a fight is won, cleared when combat is left ([Game 28]). */
	combatGains: CombatGains | null
	/** Who downed the last party member, shown on the game over popup ([Combat 26]). */
	slainBy: string | null
	currentZone: StoredDoc<Zone> | null
	currentScreen: GameScreen
	encounter: ActiveEncounter | null
	/** Items a GIVE_ITEM interaction is handing out; the menu is open while set. */
	givePool: GivePool | null
	/** The party is trading with a merchant; the menu is open while set ([Merchants 6]). */
	trade: TradeSession | null
	/** The party is at an innkeeper; the inn menu is open while set ([Merchants 7]). */
	inn: TradeSession | null
	/** Characters waiting at each inn, by the innkeeper placement's `uid`. Runtime only. */
	innRosters: Record<string, PlayerCharacter[]>
	/** The party is at a barkeep; the tavern menu is open while set ([Merchants 8]). */
	tavern: TradeSession | null
	/** The party is at a trainer; the training menu is open while set ([Trainers 12]). */
	trainer: TradeSession | null
	/** Rumors heard, by the barkeep placement's `uid`: the rumors' `uid`s. Runtime only. */
	heardRumors: Record<string, string[]>
	/** What each placed merchant holds, by placement `uid`. Runtime only. */
	merchantRuntimes: Record<string, MerchantRuntime>
	/** The open command is waiting for a direction or a character. */
	openPrompt: OpenPrompt | null
	getPrompt: GetPrompt | null
	/** The move command is waiting for a direction ([Game 31]). */
	movePrompt: MovePrompt | null
	restPrompt: RestPrompt | null
	/** The talk command is waiting for a direction ([Game 25]). */
	talkPrompt: TalkPrompt | null
	/** The look command is waiting for a direction ([Game 37]). */
	lookPrompt: LookPrompt | null
	/** The search command is waiting for a direction or a character ([Game 38]). */
	searchPrompt: SearchPrompt | null
	/** The use command is waiting for a direction, a character or an item ([Game 32]). */
	objectUsePrompt: ObjectUsePrompt | null
	/** A spell's light on the party ([Spells 8]); it burns with the clock. */
	partyLight: PartyLight | null
	partyBuff: PartyBuff | null
	/** The cast command is waiting for a choice ([Spells 6]). */
	castPrompt: CastPrompt | null
	inspectedCharacterId: string | null
	inspectedContext: CharacterSheetContext
	isMapLoading: boolean
	playerPosition: Position
	party: PlayerCharacter[]
	/** Game-wide flags ([Interactions 30]). */
	globalFlags: Record<string, FlagValue>
	/** The save command is waiting for a title or a yes ([Game 41]). */
	savePrompt: SavePrompt | null
	/** The Game Options menu is open ([Game 45]). */
	isGameOptionsOpen: boolean
	/** The command reference at the bottom of the map screen. */
	isCommandsOpen: boolean
	toggleCommands: () => void
	/** The title last saved or loaded, offered by the next save. */
	saveTitle: string | null
	selectedCharId: string
	selectedTargetIndex: number
	subPhase: PlanningSubPhase
	/** The second hand still waiting for its command ([Combat 39]). */
	pendingHand: 'hand1' | 'hand2' | null
	pendingCast: PendingCast | null
	/** Mutable copy of `currentZone.placements`; the zone itself is never changed. */
	runtimePlacements: Partial<Record<CellKey, Placement[]>>
	/** Runtime placements of the zones left behind, by zone `_id`, so changes last the session. */
	zoneRuntimes: Record<string, Partial<Record<CellKey, Placement[]>>>
	/** Where each portal was entered from, newest last; a `{ back: true }` destination pops it. */
	entryStack: { zoneId: string; pos: Position }[]
	/**
	 * Zone flags ([Interactions 17], tools DATA-MODEL.md 4.9): by zone `_id`, then
	 * each object's entry (its flag name, else its uid), then the flag.
	 */
	zoneFlags: Record<string, Record<string, Record<string, FlagValue>>>
	/** Times each interaction has run, keyed `uid:interactionId` (see `runKey`). */
	interactionRuns: Record<string, number>
	/** Placement uids whose set encounter has been won (DATA-MODEL.md 10). */
	beatenEncounters: Record<string, true>
	/** Minutes passed since the start of day 1 (tools DATA-MODEL.md 11). */
	minutes: number
	logs: string[]
	/** How many of the newest logs came from the last command (highlighted). */
	latestLogCount: number
	/** Set on each key press; the next log line then starts a new command. */
	newCommand: boolean

	// Actions
	selectCharacter: (id: string) => void
	addLog: (message: string) => void
	startCommand: () => void
	setFlag: (
		zoneId: string,
		entry: string,
		flag: string,
		value?: FlagValue,
	) => void
	setGlobalFlag: (flag: string, value?: FlagValue) => void
	recordRun: (key: string) => void
	markBeaten: (uid: string) => void
	passTime: (minutes: number) => void
	clearActionQueue: () => void
	queueAction: (action: QueuedAction) => void
	resetPlanning: () => void
	setActiveCharacter: (id: number) => void
	setCombatPhase: (phase: CombatPhase) => void
	setCombatGains: (gains: CombatGains | null) => void
	setSlainBy: (name: string | null) => void
	setEncounter: (encounter: ActiveEncounter | null) => void
	setGivePool: (pool: GivePool | null) => void
	setTrade: (trade: TradeSession | null) => void
	setInn: (inn: TradeSession | null) => void
	setInnRoster: (uid: string, roster: PlayerCharacter[]) => void
	setTavern: (tavern: TradeSession | null) => void
	setTrainer: (trainer: TradeSession | null) => void
	hearRumor: (uid: string, rumorUid: string) => void
	setMerchantRuntime: (uid: string, runtime: MerchantRuntime) => void
	setOpenPrompt: (prompt: OpenPrompt | null) => void
	setGetPrompt: (prompt: GetPrompt | null) => void
	setTalkPrompt: (prompt: TalkPrompt | null) => void
	setLookPrompt: (prompt: LookPrompt | null) => void
	setSearchPrompt: (prompt: SearchPrompt | null) => void
	setObjectUsePrompt: (prompt: ObjectUsePrompt | null) => void
	setMovePrompt: (prompt: MovePrompt | null) => void
	setCastPrompt: (prompt: CastPrompt | null) => void
	setRestPrompt: (prompt: RestPrompt | null) => void
	setInspectedCharacter: (
		characterId: string | null,
		context?: CharacterSheetContext,
	) => void
	setParty: (party: PlayerCharacter[]) => void
	setSavePrompt: (prompt: SavePrompt | null) => void
	setGameOptionsOpen: (isOpen: boolean) => void
	setSubPhase: (phase: PlanningSubPhase) => void
	setPendingHand: (hand: 'hand1' | 'hand2' | null) => void
	setPendingCast: (cast: PendingCast | null) => void
	setPlayerPosition: (position: Position) => void
	setScreen: (screen: GameScreen) => void
	setSelectedTargetIndex: (index: number) => void
	setCurrentZone: (zone: StoredDoc<Zone>) => void
	setRuntimePlacements: (
		placements: Partial<Record<CellKey, Placement[]>>,
	) => void
	pushEntry: (entry: { zoneId: string; pos: Position }) => void
	popEntry: () => void
	/** Forgets everything the player changed: flags, run counts, zone changes. */
	resetRuntime: () => void
}

export const useGameStore = create<GameState>((set, get) => ({
	activeCharacter: 0,
	actionQueue: [],
	combatPhase: null,
	combatGains: null,
	slainBy: null,
	currentScreen: 'INTRO',
	currentZone: null,
	encounter: null,
	givePool: null,
	openPrompt: null,
	getPrompt: null,
	trade: null,
	inn: null,
	innRosters: {},
	tavern: null,
	trainer: null,
	heardRumors: {},
	merchantRuntimes: {},
	talkPrompt: null,
	lookPrompt: null,
	searchPrompt: null,
	objectUsePrompt: null,
	partyLight: null,
	partyBuff: null,
	castPrompt: null,
	movePrompt: null,
	restPrompt: null,
	inspectedCharacterId: null,
	inspectedContext: 'GUILD',
	isMapLoading: false,
	zoneFlags: {},
	interactionRuns: {},
	beatenEncounters: {},
	minutes: 0,
	logs: [],
	latestLogCount: 0,
	newCommand: true,
	playerPosition: { x: 3, y: 3 },
	party: [],
	globalFlags: {},
	savePrompt: null,
	saveTitle: null,
	isGameOptionsOpen: false,
	isCommandsOpen: false,
	selectedCharId: 'char-1',
	subPhase: 'ACTION_SELECT',
	pendingHand: null,
	pendingCast: null,
	selectedTargetIndex: 0,
	runtimePlacements: {},
	zoneRuntimes: {},
	entryStack: [],

	selectCharacter: (id: string) => set({ selectedCharId: id }),

	// Lines logged by one key press count as one command ([Game 19]).
	addLog: (message: string) =>
		set((state) => ({
			logs: [message, ...state.logs.slice(0, MAX_LOG_MESSAGES - 1)],
			latestLogCount: state.newCommand ? 1 : state.latestLogCount + 1,
			newCommand: false,
		})),

	startCommand: () => set({ newCommand: true }),

	setFlag: (zoneId, entry, flag, value = true) =>
		set((state) => {
			const zone = state.zoneFlags[zoneId] ?? {}
			return {
				zoneFlags: {
					...state.zoneFlags,
					[zoneId]: { ...zone, [entry]: { ...zone[entry], [flag]: value } },
				},
			}
		}),

	setGlobalFlag: (flag, value = true) =>
		set((state) => ({
			globalFlags: { ...state.globalFlags, [flag]: value },
		})),

	recordRun: (key) =>
		set((state) => ({
			interactionRuns: {
				...state.interactionRuns,
				[key]: (state.interactionRuns[key] ?? 0) + 1,
			},
		})),

	markBeaten: (uid) =>
		set((state) => ({
			beatenEncounters: { ...state.beatenEncounters, [uid]: true },
		})),

	// Lit lights burn with the clock ([Game 36]), and every birthday it passes
	// ages the party by a year ([Time 10]). This changes the party, so read it
	// again afterwards.
	passTime: (minutes) => {
		const state = get()
		const next = state.minutes + minutes
		const years = yearsBetween(state.minutes, next)
		const burnt = burnLights(
			state.party,
			minutes,
			useContentStore.getState().items,
		)
		const light = state.partyLight
		const lightLeft = light ? light.minutes - minutes : 0
		const buff = state.partyBuff
		const buffLeft = buff ? buff.minutes - minutes : 0
		set({
			minutes: next,
			partyLight:
				light && lightLeft > 0 ? { ...light, minutes: lightLeft } : null,
			partyBuff: buff && buffLeft > 0 ? { ...buff, minutes: buffLeft } : null,
			party:
				years === 0
					? burnt.party
					: burnt.party.map((c) =>
							c.age === undefined ? c : { ...c, age: c.age + years },
						),
		})
		for (const message of burnt.messages) get().addLog(`> ${message}`)
		if (light && lightLeft <= 0) get().addLog("> The party's light fades.")
		if (buff && buffLeft <= 0) get().addLog(`> ${buff.name} fades.`)
	},

	clearActionQueue: () => set({ actionQueue: [] }),

	queueAction: (action) =>
		set((state) => ({
			actionQueue: [...state.actionQueue, action],
		})),
	resetPlanning: () =>
		set({ actionQueue: [], activeCharacter: 0, combatPhase: 'PLANNING' }),

	setActiveCharacter: (id) => set({ activeCharacter: id }),
	setInspectedCharacter: (characterId, context = 'GUILD') =>
		set({ inspectedCharacterId: characterId, inspectedContext: context }),
	setCombatPhase: (phase) => set({ combatPhase: phase }),
	setCombatGains: (gains) => set({ combatGains: gains }),
	setSlainBy: (name) => set({ slainBy: name }),
	setEncounter: (encounter) => set({ encounter }),
	setGivePool: (givePool) => set({ givePool }),
	setOpenPrompt: (openPrompt) => set({ openPrompt }),
	setGetPrompt: (getPrompt) => set({ getPrompt }),
	setTrade: (trade) => set({ trade }),
	setInn: (inn) => set({ inn }),
	setTavern: (tavern) => set({ tavern }),
	setTrainer: (trainer) => set({ trainer }),
	hearRumor: (uid, rumorUid) =>
		set((state) => {
			const heard = state.heardRumors[uid] ?? []
			return heard.includes(rumorUid)
				? state
				: { heardRumors: { ...state.heardRumors, [uid]: [...heard, rumorUid] } }
		}),
	setInnRoster: (uid, roster) =>
		set((state) => ({ innRosters: { ...state.innRosters, [uid]: roster } })),
	setMerchantRuntime: (uid, runtime) =>
		set((state) => ({
			merchantRuntimes: { ...state.merchantRuntimes, [uid]: runtime },
		})),
	setTalkPrompt: (talkPrompt) => set({ talkPrompt }),
	setLookPrompt: (lookPrompt) => set({ lookPrompt }),
	setSearchPrompt: (searchPrompt) => set({ searchPrompt }),
	setObjectUsePrompt: (objectUsePrompt) => set({ objectUsePrompt }),
	setMovePrompt: (movePrompt) => set({ movePrompt }),
	setCastPrompt: (castPrompt) => set({ castPrompt }),
	setRestPrompt: (restPrompt) => set({ restPrompt }),
	setParty: (party) => set({ party }),
	setPlayerPosition: (position: Position) => set({ playerPosition: position }),
	setSavePrompt: (savePrompt) => set({ savePrompt }),
	setGameOptionsOpen: (isGameOptionsOpen) => set({ isGameOptionsOpen }),
	toggleCommands: () =>
		set((state) => ({ isCommandsOpen: !state.isCommandsOpen })),
	setScreen: (screen) => set({ currentScreen: screen }),
	setSelectedTargetIndex: (index) => set({ selectedTargetIndex: index }),
	setSubPhase: (phase) => set({ subPhase: phase }),
	setPendingHand: (hand) => set({ pendingHand: hand }),
	setPendingCast: (cast) => set({ pendingCast: cast }),
	setCurrentZone: (zone) =>
		set((state) => {
			// Keep the zone being left, and bring back this one's if it was visited.
			const zoneRuntimes = { ...state.zoneRuntimes }
			if (state.currentZone) {
				zoneRuntimes[state.currentZone._id] = state.runtimePlacements
			}
			return {
				currentZone: zone,
				zoneRuntimes,
				runtimePlacements:
					zoneRuntimes[zone._id] ?? structuredClone(zone.placements ?? {}),
			}
		}),

	setRuntimePlacements: (runtimePlacements) => set({ runtimePlacements }),

	pushEntry: (entry) =>
		set((state) => ({ entryStack: [...state.entryStack, entry] })),
	popEntry: () =>
		set((state) => ({ entryStack: state.entryStack.slice(0, -1) })),
	resetRuntime: () =>
		set({
			currentZone: null,
			givePool: null,
			trade: null,
			inn: null,
			innRosters: {},
			tavern: null,
			trainer: null,
			heardRumors: {},
			merchantRuntimes: {},
			openPrompt: null,
			getPrompt: null,
			talkPrompt: null,
			lookPrompt: null,
			searchPrompt: null,
			objectUsePrompt: null,
			partyLight: null,
			partyBuff: null,
			castPrompt: null,
			movePrompt: null,
			restPrompt: null,
			savePrompt: null,
			saveTitle: null,
			isGameOptionsOpen: false,
			globalFlags: {},
			zoneFlags: {},
			interactionRuns: {},
			beatenEncounters: {},
			minutes: 0,
			runtimePlacements: {},
			zoneRuntimes: {},
			entryStack: [],
		}),
}))
