import { CommandList } from '@/components/commands/CommandList'
import { type CommandHelp } from '@/constants'
import { useGameStore } from '@/store/useGameStore'

/**
 * The command reference, hidden behind a tab at the bottom of the map screen
 * ([Game 46]). It opens over the screen and stays open while the party plays.
 */
export const CommandDrawer = ({ commands }: { commands: CommandHelp[] }) => {
	const isOpen = useGameStore((state) => state.isCommandsOpen)
	const toggle = useGameStore((state) => state.toggleCommands)

	return (
		// Holds the closed tab's height, so it covers nothing until opened.
		<div className='relative h-6 shrink-0'>
			<div className='absolute inset-x-0 bottom-0 z-30 flex flex-col items-center'>
				<button
					type='button'
					aria-expanded={isOpen}
					// Never focused, so the game's Space and Enter can't press it.
					onMouseDown={(event) => event.preventDefault()}
					onClick={toggle}
					className='h-6 cursor-pointer rounded-t-lg border-2 border-b-0 border-slate-700 bg-slate-900 px-6 text-xs font-semibold tracking-wider text-slate-400 uppercase hover:text-amber-400'
				>
					{isOpen ? '▾' : '▴'} Commands (Ctrl+C)
				</button>
				{isOpen && (
					<div className='max-h-[40vh] w-full overflow-y-auto border-t-2 border-slate-700 bg-slate-900 p-3 shadow-2xl'>
						<CommandList commands={commands} />
					</div>
				)}
			</div>
		</div>
	)
}
