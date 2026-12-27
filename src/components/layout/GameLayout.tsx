interface GameLayoutProps {
	/** Combat swaps the map for the encounter and hides the commands. */
	inCombat: boolean
	header: React.ReactNode
	mapViewport: React.ReactNode
	encounterViewport: React.ReactNode
	/** The party's buffs, under the map or the encounter ([Spells 10]). */
	buffBar: React.ReactNode
	/** The time, above the event log ([Time 3]). */
	clock: React.ReactNode
	eventLog: React.ReactNode
	commandList: React.ReactNode
	partyRoster: React.ReactNode
	footer: React.ReactNode
}

export const GameLayout = ({
	inCombat,
	header,
	mapViewport,
	encounterViewport,
	buffBar,
	clock,
	eventLog,
	commandList,
	partyRoster,
	footer,
}: GameLayoutProps) => {
	return (
		<div className='flex h-screen flex-col overflow-hidden bg-slate-950 font-mono text-slate-100 select-none'>
			{/* Top Header */}
			{header}

			{/* Main Content Body */}
			<div className='flex min-h-0 flex-1'>
				<div className='flex min-w-0 flex-1 flex-col gap-3 p-3'>
					<div className='flex min-h-0 flex-1 items-start justify-center gap-3'>
						<div className='flex shrink-0 flex-col gap-3 self-stretch'>
							{inCombat ? (
								// The encounter takes the map's place and the log stays where it is
								// in exploration, so there is one place to look for it ([Game 27]).
								<div className='flex min-h-0 w-136 flex-1 flex-col rounded-lg border-2 border-slate-800 bg-slate-900 p-3'>
									{encounterViewport}
								</div>
							) : (
								<div className='flex shrink-0 flex-col rounded-lg border-2 border-slate-800 bg-slate-900 p-3'>
									{mapViewport}
								</div>
							)}
							{buffBar}
						</div>
						{/* Roster above the time and log, capped so a wide window
						    doesn't stretch them ([Game 46]). */}
						<div className='flex max-w-2xl min-w-0 flex-1 flex-col gap-3 self-stretch'>
							<div className='shrink-0 rounded-lg border-2 border-slate-800 bg-slate-900 p-3'>
								{partyRoster}
							</div>
							<div className='rounded-lg border-2 border-slate-800 bg-slate-900 p-3'>
								{clock}
							</div>
							<div className='flex min-h-0 flex-1 flex-col rounded-lg border-2 border-slate-800 bg-slate-900 p-3'>
								{eventLog}
							</div>
						</div>
					</div>
				</div>
			</div>

			{!inCombat && commandList}

			{/* Footer Hotkeys */}
			{footer}
		</div>
	)
}
