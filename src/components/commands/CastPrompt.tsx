import { useEffect } from 'react'
import { combatEngine, getGameEngine, inputManager } from '@/engine'
import { useContentStore } from '@/store/useContentStore'
import { useGameStore } from '@/store/useGameStore'
import { maxCastLevel } from '@/utils'

// The cast command's prompts on the map ([Spells 6]): who casts, which spell,
// at what level, then on whom. Escape cancels at any step and costs nothing.
export const CastPrompt = () => {
	const prompt = useGameStore((state) => state.castPrompt)
	const party = useGameStore((state) => state.party)
	const spells = useContentStore((state) => state.spells)
	const classes = useContentStore((state) => state.classes)
	const setPrompt = useGameStore((state) => state.setCastPrompt)

	useEffect(() => {
		// The latest handler runs first, so the map's movement keys don't fire.
		const unbind = inputManager.registerHandler((key) => {
			if (!prompt) return false
			if (key === 'Escape') {
				setPrompt(null)
			} else if (/^[1-9]$/.test(key)) {
				getGameEngine().castChoose(Number(key))
			}
			return true
		})
		return () => unbind()
	}, [prompt, setPrompt])

	if (!prompt) return null

	const ordered = [...party].sort((a, b) => a.order - b.order)
	const caster =
		prompt.step === 'caster'
			? undefined
			: party.find((c) => c.id === prompt.casterId)
	const spell =
		prompt.step === 'level' || prompt.step === 'target'
			? spells.get(prompt.spellId)
			: undefined

	let title = 'Who casts?'
	let choices: string[] = []
	if (prompt.step === 'caster') {
		choices = getGameEngine()
			.casters()
			.map((c) => `[${c.number}] ${c.character.name}`)
	} else if (prompt.step === 'spell' && caster) {
		title = 'Which spell?'
		choices = combatEngine
			.castableSpells(caster)
			.map((s, i) => `[${i + 1}] ${s.name} (${s.spCost} SP)`)
	} else if (prompt.step === 'level' && caster && spell) {
		title = `Level of ${spell.name}?`
		choices = Array.from(
			{ length: maxCastLevel(classes, caster, spell) },
			(_, i) => `[${i + 1}] ${(i + 1) * spell.spCost} SP`,
		)
	} else if (spell) {
		title = `Cast ${spell.name} on?`
		choices = ordered.map(
			(c, i) => `[${i + 1}] ${c.name} ${c.hp.current}/${c.hp.max}`,
		)
	}

	return (
		<div className='fixed bottom-6 left-1/2 z-40 -translate-x-1/2 rounded border border-amber-500 bg-slate-900 px-4 py-2 font-mono text-xs text-amber-300 shadow-2xl'>
			<div>{title} • [ESC] Cancel</div>
			<ul className='mt-2'>
				{choices.map((label) => (
					<li key={label} className='px-2 py-0.5 text-slate-300'>
						{label}
					</li>
				))}
			</ul>
		</div>
	)
}
