import { useEffect, useState } from 'react'
import { getGameEngine, inputManager } from '@/engine'
import { SaveGameService } from '@/services/SaveGameService'
import { useGameStore } from '@/store/useGameStore'
import type { SaveGame } from '@/types'
import { cn, formatSavedAt } from '@/utils'

const OPTIONS = [
	{ id: 'save', label: 'Save' },
	{ id: 'saveQuit', label: 'Save and Quit' },
	{ id: 'quit', label: 'Quit' },
	{ id: 'load', label: 'Load Saved Game' },
] as const

type View =
	| { step: 'menu' }
	| { step: 'confirm'; choice: 'save' | 'saveQuit' | 'quit' }
	| { step: 'list' }
	| { step: 'confirmLoad'; save: SaveGame }

const QUESTIONS = {
	save: 'Save the game?',
	saveQuit: 'Save the game and quit?',
	quit: 'Quit without saving? Anything since your last save is lost.',
}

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

// The Game Options menu ([Game 45]). Every choice asks before it does anything.
export const GameOptionsMenu = () => {
	const setOpen = useGameStore((state) => state.setGameOptionsOpen)
	const [view, setView] = useState<View>({ step: 'menu' })
	const [{ saves, error }, setSaved] = useState(readSaves)
	const [selected, setSelected] = useState(0)
	const [notice, setNotice] = useState<string>()
	const [isLoading, setIsLoading] = useState(false)

	useEffect(() => {
		const choose = (id: (typeof OPTIONS)[number]['id']) => {
			setNotice(undefined)
			if (id === 'load') {
				setSaved(readSaves())
				setSelected(0)
				setView({ step: 'list' })
			} else {
				setView({ step: 'confirm', choice: id })
			}
		}

		const confirm = (choice: 'save' | 'saveQuit' | 'quit') => {
			if (choice === 'quit') {
				getGameEngine().quitToMainMenu()
				return
			}
			setOpen(false)
			useGameStore
				.getState()
				.setSavePrompt({ step: 'title', thenQuit: choice === 'saveQuit' })
		}

		const load = async (save: SaveGame) => {
			setIsLoading(true)
			const problem = await getGameEngine().loadGame(save)
			// On success the menu is gone.
			if (problem) {
				setNotice(problem)
				setView({ step: 'list' })
				setIsLoading(false)
			}
		}

		// The latest handler runs first and takes every key, so no map command
		// runs behind the menu.
		const unbind = inputManager.registerHandler((key, event) => {
			// Or the key also clicks a focused button, or lands in the save title.
			// Browser shortcuts such as a reload are left alone.
			if (!event.metaKey && !event.ctrlKey) event.preventDefault()
			if (isLoading) return true
			const k = key.toLowerCase()
			const isBack = key === 'Escape'
			if (view.step === 'menu') {
				const option = OPTIONS[Number(key) - 1]
				if (option) choose(option.id)
				else if (isBack || k === 'x') setOpen(false)
			} else if (view.step === 'confirm') {
				if (k === 'y') confirm(view.choice)
				else if (k === 'n' || isBack) setView({ step: 'menu' })
			} else if (view.step === 'confirmLoad') {
				if (k === 'y') void load(view.save)
				else if (k === 'n' || isBack) setView({ step: 'list' })
			} else if (isBack) {
				setView({ step: 'menu' })
			} else if (saves.length > 0) {
				if (key === 'ArrowUp') {
					setSelected((i) => (i - 1 + saves.length) % saves.length)
				} else if (key === 'ArrowDown') {
					setSelected((i) => (i + 1) % saves.length)
				} else if (key === 'Enter' || key === ' ') {
					setNotice(undefined)
					setView({ step: 'confirmLoad', save: saves[selected] })
				}
			}
			return true
		})
		return () => unbind()
	}, [view, saves, selected, isLoading, setOpen])

	return (
		<div className='fixed inset-0 z-40 flex items-center justify-center bg-slate-950/70'>
			<div className='w-full max-w-md rounded border border-amber-500 bg-slate-900 p-4 font-mono text-xs text-amber-300 shadow-2xl'>
				<h2 className='mb-3 text-sm font-bold tracking-wider text-amber-500'>
					Game Options
				</h2>

				{view.step === 'menu' && (
					<>
						<ul className='space-y-1'>
							{OPTIONS.map((option, i) => (
								<li key={option.id} className='text-slate-200'>
									<span className='font-bold text-amber-500'>[{i + 1}]</span>{' '}
									{option.label}
								</li>
							))}
						</ul>
						<p className='mt-3 text-slate-500'>[ESC] or [X] Close</p>
					</>
				)}

				{view.step === 'confirm' && (
					<>
						<p>{QUESTIONS[view.choice]}</p>
						<p className='mt-3 text-slate-500'>[Y] Yes • [N] No</p>
					</>
				)}

				{view.step === 'confirmLoad' && (
					<>
						<p>
							{isLoading
								? 'Loading...'
								: `Load "${view.save.title}"? Anything since your last save is lost.`}
						</p>
						<p className='mt-3 text-slate-500'>[Y] Yes • [N] No</p>
					</>
				)}

				{view.step === 'list' && (
					<>
						<ul className='max-h-60 overflow-y-auto'>
							{saves.map((save, i) => (
								<li
									key={save.title}
									ref={(el) => {
										if (i === selected) el?.scrollIntoView({ block: 'nearest' })
									}}
									className={cn(
										'flex justify-between gap-4 px-2 py-0.5 text-slate-300',
										i === selected && 'bg-amber-500 text-slate-900',
									)}
								>
									<span>{save.title}</span>
									<span className='shrink-0'>
										{formatSavedAt(save.savedAt)}
									</span>
								</li>
							))}
						</ul>
						{saves.length === 0 && !error && <p>No saved games yet.</p>}
						{(notice ?? error) && <p className='mt-2'>{notice ?? error}</p>}
						<p className='mt-3 text-slate-500'>
							[Arrows] choose • [ENTER] Load • [ESC] Back
						</p>
					</>
				)}
			</div>
		</div>
	)
}
