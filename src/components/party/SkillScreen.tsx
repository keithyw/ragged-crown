import { useCallback, useEffect, useState } from 'react'
import { SKILL_CATEGORIES } from '@/constants'
import { getGameEngine, inputManager } from '@/engine'
import { useContentStore } from '@/store/useContentStore'
import type { PlayerCharacter } from '@/types'
import { cn, skillPointsLeft, skillSpend, type SkillRaises } from '@/utils'

// Skills and the points to raise them ([Classes 19]). One character at a time,
// so points can't land on the wrong one.

interface SkillScreenProps {
	character: PlayerCharacter
	// False at an inn or the guild: look only.
	canSpend: boolean
	onClose: () => void
}

export const SkillScreen = ({
	character,
	canSpend,
	onClose,
}: SkillScreenProps) => {
	const skillDefs = useContentStore((state) => state.skills)
	const classDefs = useContentStore((state) => state.classes)
	const [tab, setTab] = useState(0)
	const [cursor, setCursor] = useState(0)
	const [raises, setRaises] = useState<SkillRaises>({})
	const [asking, setAsking] = useState<'confirm' | 'discard' | null>(null)
	const [notice, setNotice] = useState('')

	const { category, label } = SKILL_CATEGORIES[tab]
	const rows = (character.skills ?? []).flatMap(({ skillId, points }) => {
		const def = skillDefs.get(skillId)
		return def?.category === category
			? [{ skillId, points, name: def.name }]
			: []
	})

	const left = skillPointsLeft(character, classDefs)
	const spend = skillSpend(character, raises, skillDefs, left)
	const changed = Object.values(raises).some((n) => n > 0)

	const changeTab = useCallback((step: number) => {
		const count = SKILL_CATEGORIES.length
		setTab((t) => (t + step + count) % count)
		setCursor(0)
		setNotice('')
	}, [])

	const change = useCallback(
		(skillId: string | undefined, step: 1 | -1) => {
			if (!canSpend || !skillId) return
			const next = { ...raises, [skillId]: (raises[skillId] ?? 0) + step }
			// Only unconfirmed raises can be taken back.
			if (next[skillId] < 0) return
			if (!skillSpend(character, next, skillDefs, left)) {
				setNotice('Not enough points.')
				return
			}
			setRaises(next)
			setNotice('')
		},
		[canSpend, raises, character, skillDefs, left],
	)

	const leave = useCallback(() => {
		if (changed) setAsking('discard')
		else onClose()
	}, [changed, onClose])

	const answer = useCallback(
		(yes: boolean) => {
			if (yes && asking === 'discard') onClose()
			if (yes && asking === 'confirm') {
				if (getGameEngine().raiseSkills(character.id, raises)) setRaises({})
			}
			setAsking(null)
		},
		[asking, character.id, raises, onClose],
	)

	const selected = rows[cursor]?.skillId

	useEffect(() => {
		const unbind = inputManager.registerHandler((key, event) => {
			// Otherwise the browser moves focus, and a focused button also fires.
			if (key === 'Tab' || key === 'Enter') event.preventDefault()

			if (asking) {
				const k = key.toLowerCase()
				if (k === 'y') answer(true)
				else if (k === 'n' || key === 'Escape') answer(false)
			} else if (key === 'Escape') leave()
			else if (key === 'Tab') changeTab(event.shiftKey ? -1 : 1)
			else if (key === 'ArrowUp') setCursor((c) => Math.max(0, c - 1))
			else if (key === 'ArrowDown') {
				setCursor((c) => Math.max(0, Math.min(rows.length - 1, c + 1)))
			} else if (key === 'ArrowLeft') change(selected, -1)
			else if (key === 'ArrowRight') change(selected, 1)
			else if (key === 'Enter' && changed) setAsking('confirm')
			return true
		})
		return () => unbind()
	}, [asking, answer, leave, changeTab, change, selected, rows.length, changed])

	const commands: [string, string][] = [
		['↑/↓', 'Skill'],
		...(canSpend ? ([['←/→', 'Lower / Raise']] as [string, string][]) : []),
		['TAB', 'Category'],
		...(canSpend ? ([['ENTER', 'Confirm']] as [string, string][]) : []),
		['ESC', 'Back'],
	]

	return (
		<div className='fixed inset-0 z-40 flex flex-col items-center overflow-y-auto border-4 border-slate-800 bg-slate-950 p-8 font-mono text-slate-100'>
			<h1 className='mb-6 text-3xl font-extrabold tracking-wider text-amber-500 uppercase'>
				{character.name} · Skills
			</h1>

			<div className='w-full max-w-xl'>
				<div className='flex gap-1'>
					{SKILL_CATEGORIES.map((c, i) => (
						<button
							key={c.category}
							type='button'
							onClick={() => changeTab(i - tab)}
							className={cn(
								'flex-1 rounded-t border border-b-0 p-2 text-xs font-bold uppercase',
								i === tab
									? 'border-amber-500 bg-slate-900 text-amber-400'
									: 'border-slate-800 text-slate-500 hover:text-slate-300',
							)}
						>
							{c.label}
						</button>
					))}
				</div>

				<div className='space-y-3 rounded-b border border-slate-800 bg-slate-900/60 p-4'>
					<div className='flex justify-between text-xs text-slate-400 uppercase'>
						<span>
							{label} points:{' '}
							<span className='font-bold text-amber-400'>
								{left[category] - (spend?.[category] ?? 0)}
							</span>
						</span>
						<span>
							Free points:{' '}
							<span className='font-bold text-amber-400'>
								{left.free - (spend?.free ?? 0)}
							</span>
						</span>
					</div>

					<div className='flex justify-between border-b border-slate-800 pb-1 text-xs font-bold tracking-widest text-amber-500 uppercase'>
						<span>Skill</span>
						<span>Points</span>
					</div>

					<div className='min-h-48 space-y-1.5'>
						{rows.length === 0 && (
							<p className='text-xs text-slate-600'>No skills here yet.</p>
						)}
						{rows.map((row, i) => {
							const raised = raises[row.skillId] ?? 0
							return (
								<div
									key={row.skillId}
									onClick={() => setCursor(i)}
									className={cn(
										'flex cursor-pointer justify-between rounded border p-2 text-xs',
										i === cursor
											? 'border-amber-400 bg-amber-950/20'
											: 'border-slate-800 bg-slate-950/60 text-slate-400',
									)}
								>
									<span className='font-bold uppercase'>{row.name}</span>
									<span className='flex items-center gap-3 font-bold text-amber-300'>
										{canSpend && (
											<button
												type='button'
												onClick={() => change(row.skillId, -1)}
												className='text-slate-500 hover:text-amber-400'
											>
												[-]
											</button>
										)}
										<span>
											{row.points}
											{raised > 0 && (
												<span className='text-emerald-400'>
													{' '}
													→ {row.points + raised}
												</span>
											)}
										</span>
										{canSpend && (
											<button
												type='button'
												onClick={() => change(row.skillId, 1)}
												className='text-slate-500 hover:text-amber-400'
											>
												[+]
											</button>
										)}
									</span>
								</div>
							)
						})}
					</div>

					<div className='h-5 text-center text-sm font-bold text-rose-400'>
						{notice}
					</div>
				</div>

				<div className='mt-4 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm'>
					{commands.map(([key, text]) => (
						<span key={key} className='text-slate-300'>
							<span className='mr-1.5 font-bold text-amber-400'>[{key}]</span>
							{text}
						</span>
					))}
				</div>
			</div>

			{asking && (
				<div className='fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-6'>
					<div className='w-full max-w-md space-y-4 rounded border border-amber-500 bg-slate-900 p-6 text-center shadow-2xl'>
						<h4 className='text-sm font-bold tracking-wider text-amber-500 uppercase'>
							{asking === 'confirm'
								? 'Make these raises permanent?'
								: 'Discard these raises?'}
						</h4>
						<div className='flex justify-center gap-4'>
							<button
								type='button'
								onClick={() => answer(true)}
								className='rounded border border-amber-500 bg-amber-950/50 px-4 py-2 text-xs font-bold text-amber-400'
							>
								[ Y ] Yes
							</button>
							<button
								type='button'
								onClick={() => answer(false)}
								className='rounded border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-bold text-slate-300'
							>
								[ N / ESC ] No
							</button>
						</div>
					</div>
				</div>
			)}
		</div>
	)
}
