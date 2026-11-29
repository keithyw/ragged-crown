import { useEffect, useMemo, useState } from 'react'
import { getGameEngine, inputManager } from '@/engine'
import { useContentStore } from '@/store/useContentStore'
import { useGameStore } from '@/store/useGameStore'
import { cn, partyFood } from '@/utils'

// The rest command's prompt away from a bed ([Time 12]): which food the party
// eats, from everyone's inventory. Escape cancels.
export const RestPrompt = () => {
	const prompt = useGameStore((state) => state.restPrompt)
	const party = useGameStore((state) => state.party)
	const items = useContentStore((state) => state.items)
	const setPrompt = useGameStore((state) => state.setRestPrompt)
	const [selected, setSelected] = useState(0)
	const food = useMemo(() => partyFood(party, items), [party, items])

	useEffect(() => {
		// The latest handler runs first, so the map's movement keys don't fire.
		const unbind = inputManager.registerHandler((key) => {
			if (!prompt) return false
			const k = key.toLowerCase()
			if (key === 'Escape') {
				setPrompt(null)
			} else if (key === 'ArrowUp' || k === 'w') {
				setSelected((i) => (i - 1 + food.length) % food.length)
			} else if (key === 'ArrowDown' || k === 's') {
				setSelected((i) => (i + 1) % food.length)
			} else if (key === 'Enter') {
				getGameEngine().restWithFood(selected)
			}
			return true
		})
		return () => unbind()
	}, [prompt, food, selected, setPrompt])

	if (!prompt) return null

	return (
		<div className='fixed bottom-6 left-1/2 z-40 -translate-x-1/2 rounded border border-amber-500 bg-slate-900 px-4 py-2 font-mono text-xs text-amber-300 shadow-2xl'>
			<div>Rest - eat what? [Arrows / WS] • [ENTER] Eat • [ESC] Cancel</div>
			<ul className='mt-2 max-h-60 overflow-y-auto'>
				{food.map((f, i) => (
					<li
						key={f.uid}
						className={cn(
							'px-2 py-0.5 text-slate-300',
							i === selected && 'bg-amber-500 text-slate-900',
						)}
					>
						{f.itemName}
						{f.quantity > 1 && ` x${f.quantity}`} ({f.memberName})
					</li>
				))}
			</ul>
		</div>
	)
}
