import { useEffect, useState } from 'react'
import { getGameEngine, inputManager } from '@/engine'
import { SaveGameService } from '@/services/SaveGameService'
import { useGameStore } from '@/store/useGameStore'
import { cn, sameTitle } from '@/utils'

// Newest first. None when storage can't be read: saving reports that.
const savedTitles = (): string[] => {
	try {
		return SaveGameService.getAll()
			.sort((a, b) => b.savedAt - a.savedAt)
			.map((s) => s.title)
	} catch {
		return []
	}
}

// The save command's prompt ([Game 41]): a title, and a yes before an existing
// save is overwritten. It starts with the title last saved or loaded; the arrows
// pick another save's. Escape cancels.
export const SavePrompt = () => {
	const prompt = useGameStore((state) => state.savePrompt)
	const setPrompt = useGameStore((state) => state.setSavePrompt)
	const [title, setTitle] = useState(
		() => useGameStore.getState().saveTitle ?? '',
	)
	const [titles] = useState(savedTitles)

	useEffect(() => {
		// The latest handler runs first and takes every key, so typing a title
		// gives no map commands.
		const unbind = inputManager.registerHandler((key, event) => {
			if (!prompt) return false
			if (key === 'Escape') {
				setPrompt(null)
			} else if (prompt.step === 'confirm') {
				const k = key.toLowerCase()
				if (k === 'y') void getGameEngine().saveGame(prompt.title, true)
				else if (k === 'n') {
					setPrompt({ step: 'title', thenQuit: prompt.thenQuit })
				}
			} else if (
				(key === 'ArrowUp' || key === 'ArrowDown') &&
				titles.length > 0
			) {
				// Or the arrow also moves the text cursor.
				event.preventDefault()
				const step = key === 'ArrowDown' ? 1 : -1
				setTitle((current) => {
					const at = titles.findIndex((t) => sameTitle(t, current))
					if (at === -1) return titles[step === 1 ? 0 : titles.length - 1]
					return titles[(at + step + titles.length) % titles.length]
				})
			}
			return true
		})
		return () => unbind()
	}, [prompt, setPrompt, titles])

	if (!prompt) return null

	return (
		<div className='fixed bottom-6 left-1/2 z-40 -translate-x-1/2 rounded border border-amber-500 bg-slate-900 px-4 py-2 font-mono text-xs text-amber-300 shadow-2xl'>
			{prompt.step === 'confirm' ? (
				<div>Overwrite "{prompt.title}"? [Y] Yes • [N] No • [ESC] Cancel</div>
			) : (
				<form
					onSubmit={(e) => {
						e.preventDefault()
						void getGameEngine().saveGame(title)
					}}
				>
					<label>
						Save as:{' '}
						<input
							type='text'
							value={title}
							maxLength={40}
							autoFocus
							// The cursor at the end, ready to edit the name.
							onFocus={(e) => {
								const end = e.target.value.length
								e.target.setSelectionRange(end, end)
							}}
							onChange={(e) => setTitle(e.target.value)}
							className='rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-amber-300 outline-none focus:border-amber-400'
						/>
					</label>{' '}
					[ENTER] Save • [ESC] Cancel
					{titles.length > 0 && (
						<ul className='mt-2 max-h-40 overflow-y-auto'>
							<li className='text-slate-500'>[Arrows] pick a saved game</li>
							{titles.map((t) => (
								<li
									key={t}
									ref={(el) => {
										if (sameTitle(t, title)) {
											el?.scrollIntoView({ block: 'nearest' })
										}
									}}
									onClick={() => setTitle(t)}
									className={cn(
										'cursor-pointer px-2 py-0.5 text-slate-300',
										sameTitle(t, title) && 'bg-amber-500 text-slate-900',
									)}
								>
									{t}
								</li>
							))}
						</ul>
					)}
				</form>
			)}
		</div>
	)
}
