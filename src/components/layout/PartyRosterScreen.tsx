import { useEffect, useState } from 'react'
import { inputManager, tradeEngine } from '@/engine'
import { RosterListPanel } from '@/components/partyRoster/RosterListPanel'
import { getGameEngine } from '@/engine'
import { useCharacterCreationStore } from '@/store/useCharacterCreationStore'
import { useGameStore } from '@/store/useGameStore'
import { partyLimit } from '@/utils/character'

type ActivePanel = 'custom' | 'npc'

export const PartyRosterScreen = () => {
	const setScreen = useGameStore((state) => state.setScreen)
	const customCharacters = useCharacterCreationStore(
		(state) => state.createdCharacters,
	)

	// At an inn ([Merchants 10]) the roster is the party, those waiting here and
	// the created characters who never joined this game.
	const inn = useGameStore((state) => state.inn)
	const innName = useGameStore((state) => state.currentZone?.name)
	const limit = useGameStore((state) => partyLimit(state.globalFlags))
	const party = useGameStore((state) => state.party)
	const rosters = useGameStore((state) => state.innRosters)
	const waiting = inn ? (rosters[inn.uid] ?? []) : []
	const atInn = inn
		? [
				...[...party].sort((a, b) => a.order - b.order),
				...waiting,
				...tradeEngine.newcomers(),
			]
		: []
	// The order on arrival, so a row doesn't move when it is toggled.
	const [innOrder] = useState(() => atInn.map((c) => c.id))
	// A recruit who joins during the visit goes to the end of the list.
	const recruited = party
		.map((c) => c.id)
		.filter((id) => !innOrder.includes(id))
	const members = inn
		? [...innOrder, ...recruited].flatMap(
				(id) => atInn.find((c) => c.id === id) ?? [],
			)
		: customCharacters
	// Who the innkeeper offers ([NPCs 4]); nobody away from an inn.
	const recruitableNPCs = inn ? tradeEngine.recruits(inn.uid) : []

	// Who is in the party
	const activePartyIds = new Set(party.map((c) => c.id))
	const [notice, setNotice] = useState('')

	// Focus & Selection Navigation
	const [activePanel, setActivePanel] = useState<ActivePanel>('custom')
	const [customIndex, setCustomIndex] = useState(0)
	const [npcCursor, setNpcIndex] = useState(0)
	// The list shrinks as recruits join.
	const npcIndex = Math.min(npcCursor, Math.max(0, recruitableNPCs.length - 1))

	const currentList = activePanel === 'custom' ? members : recruitableNPCs
	const currentIndex = activePanel === 'custom' ? customIndex : npcIndex
	const setIndex = activePanel === 'custom' ? setCustomIndex : setNpcIndex

	const togglePartyMember = (characterId: string) => {
		const isActive = activePartyIds.has(characterId)
		if (inn) {
			const result = isActive
				? tradeEngine.leaveParty(characterId)
				: tradeEngine.joinParty(characterId)
			setNotice('problem' in result ? result.problem : '')
		} else if (isActive) {
			getGameEngine().removeCharacterFromParty(characterId)
		} else if (party.length < limit) {
			getGameEngine().addCharacterToParty(characterId)
		}
	}

	const leave = () => setScreen(inn ? 'INN_PARTY' : 'MAIN_MENU')

	useEffect(() => {
		const unbind = inputManager.registerHandler((key) => {
			const k = key.toLowerCase()

			// Column Switching
			if (key === 'ArrowLeft' || k === 'a') {
				setActivePanel('custom')
				return true
			}
			if (key === 'ArrowRight' || k === 'd') {
				setActivePanel('npc')
				return true
			}

			// Vertical Navigation
			if (key === 'ArrowUp' || k === 'w') {
				if (currentList.length > 0) {
					setIndex((prev) => (prev > 0 ? prev - 1 : currentList.length - 1))
				}
				return true
			}
			if (key === 'ArrowDown' || k === 's') {
				if (currentList.length > 0) {
					setIndex((prev) => (prev < currentList.length - 1 ? prev + 1 : 0))
				}
				return true
			}

			// Toggle Active Party Member
			if (key === ' ') {
				const currentChar = currentList[currentIndex]
				if (currentChar) {
					togglePartyMember(currentChar.id)
				}
				return true
			}

			if (k === 'v' || key === 'Enter') {
				const currentChar = currentList[currentIndex]
				if (currentChar) {
					getGameEngine().enterCharacterSheetMode(
						currentChar.id,
						inn ? 'INN' : 'GUILD',
					)
				}
				return true
			}

			// Back to the menu it was opened from
			if (key === 'Escape') {
				leave()
				return true
			}

			return false
		})

		return () => unbind()
		// Registered again on every render, so it always sees the current party.
	})

	return (
		<div className='flex min-h-screen flex-col items-center justify-between border-4 border-slate-800 bg-slate-950 p-6 font-mono text-slate-100'>
			{/* Header */}
			<div className='mb-4 text-center'>
				<h1 className='text-2xl font-extrabold tracking-wider text-amber-500'>
					PARTY ROSTER MANAGEMENT
				</h1>
				<p className='mt-0.5 text-xs text-slate-500 uppercase'>
					{inn
						? `${innName} • Party ${party.length}/${limit}`
						: 'Guild Hall & Bench Roster'}
				</p>
			</div>

			{/* Dual Panel Split Layout */}
			<div className='flex w-full max-w-5xl flex-1 space-x-6 py-2'>
				{/* Custom PCs Panel */}
				<RosterListPanel
					title={inn ? 'Party & Companions' : 'Custom Guild Members'}
					characters={members}
					activePartyIds={activePartyIds}
					selectedIndex={customIndex}
					isFocused={activePanel === 'custom'}
					onSelectIndex={(idx) => {
						setActivePanel('custom')
						setCustomIndex(idx)
					}}
				/>

				{/* Recruitable NPCs Panel */}
				<RosterListPanel
					title='Recruitable Mercenaries (NPCs)'
					characters={recruitableNPCs}
					activePartyIds={activePartyIds}
					selectedIndex={npcIndex}
					isFocused={activePanel === 'npc'}
					onSelectIndex={(idx) => {
						setActivePanel('npc')
						setNpcIndex(idx)
					}}
				/>
			</div>

			<p className='mb-1 h-4 text-xs font-bold text-rose-400'>{notice}</p>

			{/* Navigation Footer */}
			<div className='w-full max-w-5xl rounded border border-slate-800 bg-slate-900/60 p-3 text-center text-xs text-slate-400'>
				<div className='flex justify-around text-[11px] text-slate-400'>
					<span>[◄ / ►] Switch Columns</span>
					<span>[▲ / ▼] Navigate List</span>
					<span>[SPACE] Toggle Party</span>
					<span>[V / ENTER] View Sheet</span>
					<span>[ESC] {inn ? 'Back' : 'Main Menu'}</span>
				</div>
			</div>
		</div>
	)
}
