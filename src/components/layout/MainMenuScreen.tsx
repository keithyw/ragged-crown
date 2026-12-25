import { useMemo, useState } from 'react'
import { getGameEngine } from '@/engine'
import { useGameStore } from '@/store/useGameStore'
import { MenuScreen, type MenuItem } from './MenuScreen'

export const MainMenuScreen = () => {
	const setScreen = useGameStore((state) => state.setScreen)
	const party = useGameStore((state) => state.party)
	const addLog = useGameStore((state) => state.addLog)

	const [notice, setNotice] = useState<string | null>(null)

	const hasPartyMembers = party.length > 0

	const options = useMemo<MenuItem[]>(
		() => [
			{
				label: 'Create Character',
				onSelect: () => getGameEngine().enterCharacterCreationMode(),
			},
			{
				label: 'Party Roster & Formation',
				onSelect: () => getGameEngine().enterPartyRosterMode(),
			},
			{
				label: 'View Active Party',
				onSelect: () =>
					setNotice(
						hasPartyMembers
							? `Active Party: ${party.map((p) => p.name).join(', ')}`
							: 'No active party members to view.',
					),
			},
			{
				label: 'Settings & Options',
				onSelect: () => setNotice('Settings coming soon!'),
			},
			{
				label: 'Start New Game',
				isDisabled: !hasPartyMembers,
				onSelect: () => {
					if (!hasPartyMembers) {
						setNotice('Add at least 1 character to your party to start!')
						return
					}
					addLog('> Start A New Game...')
					void getGameEngine().startNewGame()
				},
			},
			{
				label: 'Load Saved Game',
				onSelect: () => setScreen('LOAD_GAME'),
			},
		],
		[addLog, hasPartyMembers, party, setScreen],
	)

	return (
		<MenuScreen
			title='Realm of Ignorance'
			subtitle='Main Menu'
			options={options}
			notice={notice}
		/>
	)
}
