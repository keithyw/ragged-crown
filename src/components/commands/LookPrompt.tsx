import { useEffect } from 'react'
import { getGameEngine, inputManager } from '@/engine'
import { useGameStore } from '@/store/useGameStore'

// No Space: the party can only look at a cell beside it.
const DIRECTIONS: Record<string, [number, number]> = {
	ArrowUp: [0, -1],
	w: [0, -1],
	ArrowDown: [0, 1],
	s: [0, 1],
	ArrowLeft: [-1, 0],
	a: [-1, 0],
	ArrowRight: [1, 0],
	d: [1, 0],
}

// The look command's prompt ([Game 37]): a direction. Escape cancels.
export const LookPrompt = () => {
	const prompt = useGameStore((state) => state.lookPrompt)
	const setPrompt = useGameStore((state) => state.setLookPrompt)

	useEffect(() => {
		// The latest handler runs first, so the map's movement keys don't fire.
		const unbind = inputManager.registerHandler((key) => {
			if (!prompt) return false
			if (key === 'Escape') {
				setPrompt(null)
			} else {
				const d = DIRECTIONS[key]
				if (d) getGameEngine().lookToward(d[0], d[1])
			}
			return true
		})
		return () => unbind()
	}, [prompt, setPrompt])

	if (!prompt) return null

	return (
		<div className='fixed bottom-6 left-1/2 z-40 -translate-x-1/2 rounded border border-amber-500 bg-slate-900 px-4 py-2 font-mono text-xs text-amber-300 shadow-2xl'>
			Look - which direction? [Arrows / WASD] • [ESC] Cancel
		</div>
	)
}
