import { useCallback, useEffect, useState } from 'react'
import { getGameEngine, inputManager } from '@/engine'
import { SaveGameService } from '@/services/SaveGameService'
import { useGameStore } from '@/store/useGameStore'
import type { SaveGame } from '@/types'
import { cn, formatSavedAt } from '@/utils'

// Newest first. Unreadable storage is reported, not thrown.
const readSaves = (): { saves: SaveGame[]; error?: string } => {
	try {
		const saves = SaveGameService.getAll()
		return { saves: [...saves].sort((a, b) => b.savedAt - a.savedAt) }
	} catch (e) {
		console.error('Failed to read saved games:', e)
		return { saves: [], error: 'The saved games could not be read.' }
	}
}

// The saved games to pick from ([Game 41]). Escape goes back to the menu.
export const LoadGameScreen = () => {
	const setScreen = useGameStore((state) => state.setScreen)
	const [{ saves, error }] = useState(readSaves)
	const [selected, setSelected] = useState(0)
	const [notice, setNotice] = useState(error)
	const [isLoading, setIsLoading] = useState(false)

	const load = useCallback(
		async (save: SaveGame) => {
			if (isLoading) return
			setIsLoading(true)
			setNotice(undefined)
			const problem = await getGameEngine().loadGame(save)
			// On success this screen is gone.
			if (problem) {
				setNotice(problem)
				setIsLoading(false)
			}
		},
		[isLoading],
	)

	useEffect(() => {
		const unbind = inputManager.registerHandler((key, event) => {
			const k = key.toLowerCase()
			if (isLoading) return true
			if (key === 'Escape') {
				setScreen('MAIN_MENU')
			} else if (saves.length === 0) {
				return false
			} else if (key === 'ArrowUp' || k === 'w') {
				setSelected((i) => (i - 1 + saves.length) % saves.length)
			} else if (key === 'ArrowDown' || k === 's') {
				setSelected((i) => (i + 1) % saves.length)
			} else if (key === 'Enter' || key === ' ') {
				// Or a focused button is clicked as well.
				event.preventDefault()
				void load(saves[selected])
			} else {
				return false
			}
			return true
		})
		return () => unbind()
	}, [saves, selected, isLoading, load, setScreen])

	return (
		<div className='flex min-h-screen flex-col items-center justify-between border-4 border-slate-800 bg-slate-950 p-8 font-mono text-slate-100'>
			<h1 className='pt-8 text-2xl font-extrabold tracking-wider text-amber-500'>
				Load Saved Game
			</h1>

			<div className='w-full max-w-md space-y-3'>
				<ul className='max-h-[60vh] space-y-2 overflow-y-auto p-1'>
					{saves.map((save, i) => (
						<li key={save.title}>
							<button
								type='button'
								ref={(el) => {
									if (i === selected) el?.scrollIntoView({ block: 'nearest' })
								}}
								onClick={() => {
									setSelected(i)
									void load(save)
								}}
								className={cn(
									'flex w-full justify-between gap-4 rounded border p-3 text-left',
									i === selected
										? 'border-amber-400 bg-amber-950/40 text-amber-300'
										: 'border-slate-800 bg-slate-900/60 text-slate-200',
								)}
							>
								<span className='font-semibold'>{save.title}</span>
								<span className='shrink-0 text-xs text-slate-400'>
									{formatSavedAt(save.savedAt)}
								</span>
							</button>
						</li>
					))}
				</ul>
				{saves.length === 0 && !error && (
					<p className='text-center text-sm text-slate-500'>
						No saved games yet.
					</p>
				)}
				{isLoading && (
					<p className='text-center text-sm text-slate-400'>Loading...</p>
				)}
				{notice && (
					<div className='rounded border border-amber-500/30 bg-amber-950/20 p-2 text-center text-xs text-amber-300'>
						{notice}
					</div>
				)}
			</div>

			<p className='pb-6 text-center text-xs text-slate-500'>
				[W/S] or [Arrows] to choose • [ENTER] Load • [ESC] Back
			</p>
		</div>
	)
}
