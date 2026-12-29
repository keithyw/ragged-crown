import { useEffect } from 'react'
import { CastPrompt } from '@/components/commands/CastPrompt'
import { CommandDrawer } from '@/components/commands/CommandDrawer'
import { EncounterViewport } from '@/components/encounter/EncounterViewport'
import { GiveItemMenu } from '@/components/inventory/GiveItemMenu'
import { InnMenu } from '@/components/inventory/InnMenu'
import { TavernMenu } from '@/components/inventory/TavernMenu'
import { TradeMenu } from '@/components/inventory/TradeMenu'
import { TrainerMenu } from '@/components/inventory/TrainerMenu'
import { GameOptionsMenu } from '@/components/commands/GameOptionsMenu'
import { GetPrompt } from '@/components/commands/GetPrompt'
import { LookPrompt } from '@/components/commands/LookPrompt'
import { MovePrompt } from '@/components/commands/MovePrompt'
import { RestPrompt } from '@/components/commands/RestPrompt'
import { SavePrompt } from '@/components/commands/SavePrompt'
import { SearchPrompt } from '@/components/commands/SearchPrompt'
import { ObjectUsePrompt } from '@/components/commands/ObjectUsePrompt'
import { TalkPrompt } from '@/components/commands/TalkPrompt'
import { OpenPrompt } from '@/components/commands/OpenPrompt'
import { EventLog } from '@/components/log/EventLog'
import { DayCounter } from '@/components/time/DayCounter'
import {
	CharacterCreationScreen,
	CharacterSheetScreen,
	CutSceneScreen,
	GameLayout,
	InnPartyScreen,
	LoadGameScreen,
	MainMenuScreen,
	PartyRosterScreen,
	SplashScreen,
} from '@/components/layout'
import { OverheadMap } from '@/components/map/OverheadMap'
import { BuffBar } from '@/components/party/BuffBar'
import { PartyRoster } from '@/components/party/Roster'
import { WORLD_COMMANDS } from '@/constants'
import { getGameEngine } from '@/engine'
import { useGameStore } from '@/store/useGameStore'

export default function App() {
	useEffect(() => {
		const engine = getGameEngine()
		engine.initialize()
		return () => engine.shutdown()
	}, [])

	const screen = useGameStore((state) => state.currentScreen)
	const inCombat = useGameStore((state) => state.encounter !== null)
	const isGiving = useGameStore((state) => state.givePool !== null)
	const isInn = useGameStore((state) => state.inn !== null)
	const isTavern = useGameStore((state) => state.tavern !== null)
	const isTrading = useGameStore((state) => state.trade !== null)
	const isTraining = useGameStore((state) => state.trainer !== null)
	const isOpening = useGameStore((state) => state.openPrompt !== null)
	const isGetting = useGameStore((state) => state.getPrompt !== null)
	const isTalking = useGameStore((state) => state.talkPrompt !== null)
	const isMoving = useGameStore((state) => state.movePrompt !== null)
	const isLooking = useGameStore((state) => state.lookPrompt !== null)
	const isSearching = useGameStore((state) => state.searchPrompt !== null)
	const isSaving = useGameStore((state) => state.savePrompt !== null)
	const isResting = useGameStore((state) => state.restPrompt !== null)
	const isGameOptionsOpen = useGameStore((state) => state.isGameOptionsOpen)
	const isUsing = useGameStore((state) => state.objectUsePrompt !== null)
	const isCasting = useGameStore((state) => state.castPrompt !== null)

	return (
		<>
			{screen === 'INTRO' && <SplashScreen />}
			{screen === 'MAIN_MENU' && <MainMenuScreen />}
			{screen === 'LOAD_GAME' && <LoadGameScreen />}
			{screen === 'CHARACTER_CREATION' && <CharacterCreationScreen />}
			{screen === 'CHARACTER_SHEET' && <CharacterSheetScreen />}
			{screen === 'PARTY_ROSTER' && <PartyRosterScreen />}
			{screen === 'INN_PARTY' && <InnPartyScreen />}
			{screen === 'CUT_SCENE' && <CutSceneScreen />}
			{screen === 'WORLD_MAP' && (
				<GameLayout
					inCombat={inCombat}
					header={<div>{/* <Header /> */}</div>}
					mapViewport={<OverheadMap />}
					encounterViewport={<div>{<EncounterViewport />}</div>}
					buffBar={<BuffBar />}
					clock={<DayCounter />}
					eventLog={<EventLog />}
					commandList={<CommandDrawer commands={WORLD_COMMANDS} />}
					partyRoster={<PartyRoster />}
					footer={<div>{/* <HotkeyFooter /> */}</div>}
				/>
			)}
			{screen === 'WORLD_MAP' && isGiving && <GiveItemMenu />}
			{screen === 'WORLD_MAP' && isTrading && <TradeMenu />}
			{screen === 'WORLD_MAP' && isInn && <InnMenu />}
			{screen === 'WORLD_MAP' && isTavern && <TavernMenu />}
			{screen === 'WORLD_MAP' && isTraining && <TrainerMenu />}
			{screen === 'WORLD_MAP' && isOpening && <OpenPrompt />}
			{screen === 'WORLD_MAP' && isGetting && <GetPrompt />}
			{screen === 'WORLD_MAP' && isTalking && <TalkPrompt />}
			{screen === 'WORLD_MAP' && isMoving && <MovePrompt />}
			{screen === 'WORLD_MAP' && isLooking && <LookPrompt />}
			{screen === 'WORLD_MAP' && isSearching && <SearchPrompt />}
			{screen === 'WORLD_MAP' && isResting && <RestPrompt />}
			{screen === 'WORLD_MAP' && isUsing && <ObjectUsePrompt />}
			{screen === 'WORLD_MAP' && isCasting && <CastPrompt />}
			{(screen === 'WORLD_MAP' || screen === 'INN_PARTY') && isSaving && (
				<SavePrompt />
			)}
			{screen === 'WORLD_MAP' && isGameOptionsOpen && <GameOptionsMenu />}
		</>
	)
}
