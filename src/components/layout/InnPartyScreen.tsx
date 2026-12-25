import { useCallback, useEffect, useMemo, useState } from 'react'
import { getGameEngine, inputManager } from '@/engine'
import { useGameStore } from '@/store/useGameStore'
import { MenuScreen, type MenuItem } from './MenuScreen'

type Leaving = 'saveQuit' | 'quit'

const QUESTIONS: Record<Leaving, string> = {
	saveQuit: 'Save the game and quit?',
	quit: 'Quit without saving? Anything since your last save is lost.',
}

// The Party Management Menu of an inn ([Merchants 10]): laid out as the main
// menu, under the inn's name. Escape goes back to the innkeeper.
export const InnPartyScreen = () => {
	const setScreen = useGameStore((state) => state.setScreen)
	const party = useGameStore((state) => state.party)
	const innName = useGameStore((state) => state.currentZone?.name ?? 'Inn')
	const isSaving = useGameStore((state) => state.savePrompt !== null)
	// The innkeeper's placement says whether characters can be created here.
	const canCreate = useGameStore((state) =>
		Object.values(state.runtimePlacements).some((stack) =>
			stack?.some(
				(p) => p.uid === state.inn?.uid && p.canCreateCharacters === true,
			),
		),
	)
	const [notice, setNotice] = useState<string | null>(null)
	const [leaving, setLeaving] = useState<Leaving | null>(null)

	const back = useCallback(() => getGameEngine().enterWorldMode(), [])

	// The event log isn't on screen here, so what a save reports is shown.
	useEffect(
		() =>
			useGameStore.subscribe((state, previous) => {
				if (state.logs !== previous.logs) {
					setNotice(state.logs[0]?.replace(/^> /, '') ?? null)
				}
			}),
		[],
	)

	useEffect(() => {
		if (!leaving) return
		const unbind = inputManager.registerHandler((key, event) => {
			event.preventDefault()
			const k = key.toLowerCase()
			if (k === 'y') {
				setLeaving(null)
				if (leaving === 'quit') getGameEngine().quitToMainMenu()
				else {
					useGameStore
						.getState()
						.setSavePrompt({ step: 'title', thenQuit: true })
				}
			} else if (k === 'n' || key === 'Escape') {
				setLeaving(null)
			}
			return true
		})
		return () => unbind()
	}, [leaving])

	const options = useMemo<MenuItem[]>(
		() => [
			{
				label: 'Create Character',
				isDisabled: !canCreate,
				onSelect: () =>
					setNotice(
						canCreate
							? 'Creating a character at an inn is not built yet.'
							: 'This inn cannot take on new characters.',
					),
			},
			{
				label: 'Party Roster & Formation',
				onSelect: () => getGameEngine().enterPartyRosterMode(),
			},
			{
				label: 'View Active Party',
				onSelect: () =>
					setNotice(`Active Party: ${party.map((p) => p.name).join(', ')}`),
			},
			{
				label: 'Settings & Options',
				onSelect: () => setNotice('Settings coming soon!'),
			},
			{
				label: 'Save Game',
				onSelect: () => {
					setNotice(null)
					useGameStore.getState().setSavePrompt({ step: 'title' })
				},
			},
			{ label: 'Saved Games', onSelect: () => setScreen('LOAD_GAME') },
			{ label: 'Save and Quit', onSelect: () => setLeaving('saveQuit') },
			{ label: 'Quit', onSelect: () => setLeaving('quit') },
		],
		[canCreate, party, setScreen],
	)

	return (
		<>
			<MenuScreen
				title={innName}
				subtitle='Party Management'
				options={options}
				notice={notice}
				isBlocked={isSaving || leaving !== null}
				onBack={back}
			/>
			{leaving && (
				<div className='fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-6 font-mono'>
					<div className='w-full max-w-xs space-y-3 rounded border border-amber-500 bg-slate-900 p-5 text-sm shadow-2xl'>
						<p className='text-slate-300'>{QUESTIONS[leaving]}</p>
						<p className='text-xs text-yellow-400'>[Y] Yes • [N] No</p>
					</div>
				</div>
			)}
		</>
	)
}
