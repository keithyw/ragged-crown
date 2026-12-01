import { useEffect, useMemo, useState } from 'react'
import { getGameEngine, inputManager } from '@/engine'
import { useContentStore } from '@/store/useContentStore'
import { useGameStore } from '@/store/useGameStore'
import { cn, qualifiedName } from '@/utils'

const DIRECTIONS: Record<string, [number, number]> = {
	ArrowUp: [0, -1],
	ArrowDown: [0, 1],
	ArrowLeft: [-1, 0],
	ArrowRight: [1, 0],
}

// The prompts of using an object ([Game 32]): a direction, who uses it, then,
// when it checks for an item, which one from their pack. Escape cancels at any
// step and uses nothing.
export const ObjectUsePrompt = () => {
	const prompt = useGameStore((state) => state.objectUsePrompt)
	const party = useGameStore((state) => state.party)
	const items = useContentStore((state) => state.items)
	const setPrompt = useGameStore((state) => state.setObjectUsePrompt)
	const [selected, setSelected] = useState(0)

	const pack = useMemo(
		() =>
			prompt?.step === 'item'
				? (party.find((c) => c.id === prompt.characterId)?.inventory ?? [])
				: [],
		[prompt, party],
	)

	useEffect(() => {
		// The latest handler runs first, so the map's movement keys don't fire.
		const unbind = inputManager.registerHandler((key) => {
			if (!prompt) return false
			const k = key.toLowerCase()
			if (key === 'Escape') {
				setPrompt(null)
			} else if (prompt.step === 'direction') {
				const d = DIRECTIONS[key]
				if (d) getGameEngine().objectUseToward(d[0], d[1])
			} else if (prompt.step === 'character') {
				if (/^[1-9]$/.test(key) && Number(key) <= party.length) {
					setSelected(0)
					getGameEngine().objectUseBy(prompt.pos, Number(key))
				}
			} else if (key === 'ArrowUp' || k === 'w') {
				setSelected((i) => (i - 1 + pack.length) % pack.length)
			} else if (key === 'ArrowDown' || k === 's') {
				setSelected((i) => (i + 1) % pack.length)
			} else if (key === 'Enter' && pack[selected]) {
				getGameEngine().objectUseItem(
					prompt.pos,
					prompt.characterId,
					pack[selected].uid,
				)
			}
			return true
		})
		return () => unbind()
	}, [prompt, party, pack, selected, setPrompt])

	if (!prompt) return null

	return (
		<div className='fixed bottom-6 left-1/2 z-40 -translate-x-1/2 rounded border border-amber-500 bg-slate-900 px-4 py-2 font-mono text-xs text-amber-300 shadow-2xl'>
			<div>
				{prompt.step === 'direction'
					? 'Use - which direction? [Arrows] • [ESC] Cancel'
					: prompt.step === 'character'
						? `Who uses it? (1-${party.length}) • [ESC] Cancel`
						: 'Use which item? [Arrows / WS] • [ENTER] Use • [ESC] Cancel'}
			</div>
			{prompt.step === 'item' && (
				<ul className='mt-2 max-h-60 overflow-y-auto'>
					{pack.map((entry, i) => {
						const name = items.get(entry.itemId)?.name ?? 'Unknown item'
						return (
							<li
								key={entry.uid}
								className={cn(
									'px-2 py-0.5 text-slate-300',
									i === selected && 'bg-amber-500 text-slate-900',
								)}
							>
								{qualifiedName(name, entry.qualifiers)}
								{(entry.quantity ?? 1) > 1 && ` x${entry.quantity}`}
							</li>
						)
					})}
				</ul>
			)}
		</div>
	)
}
