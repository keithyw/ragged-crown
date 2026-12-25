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

type Asking = { action: 'load' | 'delete'; save: SaveGame }

// The saved games: load one ([Game 41]) or delete it ([Game 44]). Opened from
// the main menu or an inn's ([Merchants 10]); Escape goes back there.
export const LoadGameScreen = () => {
	const setScreen = useGameStore((state) => state.setScreen)
	// At an inn a game is being played, so loading another asks first.
	const isAtInn = useGameStore((state) => state.inn !== null)
	const [{ saves, error }, setSaved] = useState(readSaves)
	const [cursor, setSelected] = useState(0)
	const selected = Math.min(cursor, Math.max(0, saves.length - 1))
	const [asking, setAsking] = useState<Asking | null>(null)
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

	const choose = useCallback(
		(save: SaveGame) => {
			if (isAtInn) setAsking({ action: 'load', save })
			else void load(save)
		},
		[isAtInn, load],
	)

	const answer = useCallback(
		(yes: boolean) => {
			if (!asking) return
			setAsking(null)
			if (!yes) return
			if (asking.action === 'load') {
				void load(asking.save)
				return
			}
			try {
				SaveGameService.delete(asking.save.title)
				setSaved(readSaves())
				setNotice(`Deleted "${asking.save.title}".`)
			} catch (e) {
				console.error('Failed to delete saved game:', e)
				setNotice('The saved game could not be deleted.')
			}
		},
		[asking, load],
	)

	useEffect(() => {
		const unbind = inputManager.registerHandler((key, event) => {
			const k = key.toLowerCase()
			if (isLoading) return true
			if (asking) {
				event.preventDefault()
				if (k === 'y') answer(true)
				else if (k === 'n' || key === 'Escape') answer(false)
				return true
			}
			if (key === 'Escape') {
				setScreen(isAtInn ? 'INN_PARTY' : 'MAIN_MENU')
			} else if (saves.length === 0) {
				return false
			} else if (key === 'ArrowUp' || k === 'w') {
				setSelected((selected - 1 + saves.length) % saves.length)
			} else if (key === 'ArrowDown' || k === 's') {
				setSelected((selected + 1) % saves.length)
			} else if (key === 'Enter' || key === ' ') {
				// Or a focused button is clicked as well.
				event.preventDefault()
				choose(saves[selected])
			} else if (k === 'x' || key === 'Delete' || key === 'Backspace') {
				event.preventDefault()
				setNotice(undefined)
				setAsking({ action: 'delete', save: saves[selected] })
			} else {
				return false
			}
			return true
		})
		return () => unbind()
	}, [saves, selected, asking, isLoading, isAtInn, choose, answer, setScreen])

	return (
		<div className='flex min-h-screen flex-col items-center justify-between border-4 border-slate-800 bg-slate-950 p-8 font-mono text-slate-100'>
			<h1 className='pt-8 text-2xl font-extrabold tracking-wider text-amber-500'>
				{isAtInn ? 'Saved Games' : 'Load Saved Game'}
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
									choose(save)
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
				[W/S] or [Arrows] to choose • [ENTER] Load • [X / DEL] Delete • [ESC]
				Back
			</p>

			{asking && (
				<div className='fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-6'>
					<div className='w-full max-w-xs space-y-3 rounded border border-amber-500 bg-slate-900 p-5 text-sm shadow-2xl'>
						<p className='text-slate-300'>
							{asking.action === 'delete'
								? `Delete "${asking.save.title}"? This cannot be undone.`
								: `Load "${asking.save.title}"? Anything since your last save is lost.`}
						</p>
						<p className='text-xs text-yellow-400'>[Y] Yes • [N] No</p>
					</div>
				</div>
			)}
		</div>
	)
}
