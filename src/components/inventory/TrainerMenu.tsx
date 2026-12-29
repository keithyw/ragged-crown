import { Fragment, useEffect, useMemo, useState } from 'react'
import type { MerchantDef } from '@shared/types'
import { CURRENCY_VALUES } from '@/constants'
import { AttributeOffer } from './AttributeOffer'
import { inputManager, tradeEngine } from '@/engine'
import { useContentStore } from '@/store/useContentStore'
import { useGameStore } from '@/store/useGameStore'
import {
	classPointsLeft,
	classRefusal,
	cn,
	isRecruit,
	levelText,
	raceRef,
	skillRefusal,
	unitPrice,
	wealth,
} from '@/utils'

// The trainer's menu ([Trainers 12]): opened by talking to a trainer. The
// classes it teaches and the skills it sells are one list for the active
// character (1-9); Enter takes a class or buys a skill. A refused one is greyed
// out with the reason.

interface Row {
	id: string
	kind: 'class' | 'skill'
	name: string
	cost: string
	// Why it can't be taken or bought right now, if so.
	refusal?: string
}

export const TrainerMenu = () => {
	const trainer = useGameStore((state) => state.trainer)
	const party = useGameStore((state) => state.party)
	const globalFlags = useGameStore((state) => state.globalFlags)
	const placement = useGameStore((state) => {
		if (!state.trainer) return undefined
		for (const stack of Object.values(state.runtimePlacements)) {
			const found = stack?.find((p) => p.uid === state.trainer?.uid)
			if (found) return found
		}
		return undefined
	})
	const entities = useContentStore((state) => state.entities)
	const classes = useContentStore((state) => state.classes)
	const skills = useContentStore((state) => state.skills)
	const races = useContentStore((state) => state.races)

	const [charIndex, setCharIndex] = useState(0)
	const [cursor, setCursor] = useState(0)
	const [message, setMessage] = useState('')
	// A first class waiting on the attribute choice ([Trainers 5]).
	const [offer, setOffer] = useState<{
		characterId: string
		classId: string
	} | null>(null)

	const members = useMemo(
		() => [...party].sort((a, b) => a.order - b.order),
		[party],
	)
	const character = members[Math.min(charIndex, members.length - 1)]
	const def = placement
		? (entities.get(placement.defId) as MerchantDef | undefined)
		: undefined
	const points = classPointsLeft(globalFlags)

	// Classes first, then skills, so one cursor walks both.
	const rows = ((): Row[] => {
		if (!placement || !character) return []
		const taughtClasses = (character.classes ?? []).flatMap((c) =>
			placement.classIds?.includes(c.classId)
				? (classes.get(c.classId) ?? [])
				: [],
		)
		const classRows = (placement.classIds ?? []).flatMap((id): Row | [] => {
			const taught = classes.get(id)
			if (!taught) return []
			return {
				id,
				kind: 'class',
				name: taught.name,
				cost: `${taught.pointCost} ${taught.pointCost === 1 ? 'point' : 'points'}`,
				refusal: classRefusal(character, taught, points),
			}
		})
		const skillRows = (placement.skillIds ?? []).flatMap((id): Row | [] => {
			const skill = skills.get(id)
			if (!skill) return []
			const price = unitPrice(skill, placement.priceAdjustment)
			return {
				id,
				kind: 'skill',
				name: skill.name,
				cost: price ? `${price.amount} ${price.currency}` : '—',
				refusal: skillRefusal(character, id, taughtClasses, price),
			}
		})
		return [...classRows, ...skillRows]
	})()
	const at = Math.min(cursor, Math.max(0, rows.length - 1))

	useEffect(() => {
		// The offer takes the keys while it is open.
		if (!trainer || !character || offer) return
		const unbind = inputManager.registerHandler((key) => {
			if (key === 'Escape') {
				tradeEngine.closeTrainer()
			} else if (/^[1-9]$/.test(key) && Number(key) <= members.length) {
				setCharIndex(Number(key) - 1)
				setMessage('')
			} else if (key === 'ArrowUp') {
				setCursor((c) => Math.max(0, c - 1))
			} else if (key === 'ArrowDown') {
				setCursor((c) => Math.min(rows.length - 1, c + 1))
			} else if (key === 'Enter' && rows[at]) {
				const { kind, id } = rows[at]
				const { refusal } = rows[at]
				if (kind === 'class' && !refusal && !isRecruit(character)) {
					setOffer({ characterId: character.id, classId: id })
					setMessage('')
					return true
				}
				const result =
					kind === 'class'
						? tradeEngine.takeClass(character.id, id)
						: tradeEngine.buySkill(character.id, id)
				setMessage('problem' in result ? result.problem : '')
			}
			return true
		})
		return () => unbind()
	}, [trainer, character, members, rows, at, offer])

	if (!trainer || !character) return null

	const offered = offer ? classes.get(offer.classId) : undefined
	const student = members.find((m) => m.id === offer?.characterId)
	if (offered && student) {
		return (
			<AttributeOffer
				character={student}
				race={races.get(raceRef(races, student.raceId))}
				taken={offered}
				onCancel={() => setOffer(null)}
				onConfirm={(attributes) => {
					const result = tradeEngine.takeClass(
						student.id,
						offer!.classId,
						attributes,
					)
					setMessage('problem' in result ? result.problem : '')
					setOffer(null)
				}}
			/>
		)
	}

	return (
		<div className='fixed inset-x-3 bottom-3 z-40 max-h-[55vh] overflow-y-auto rounded border-2 border-amber-500 bg-slate-900 p-4 font-mono text-sm shadow-2xl'>
			<div className='mb-2 flex flex-wrap items-baseline justify-between gap-2'>
				<h4 className='text-xs font-bold tracking-widest text-amber-500 uppercase'>
					{placement?.name ?? def?.name ?? 'Trainer'}
				</h4>
				<div className='flex gap-3 text-xs'>
					{members.map((m, i) => (
						<span
							key={m.id}
							className={cn(
								i === charIndex ? 'font-bold text-amber-300' : 'text-slate-300',
							)}
						>
							[{i + 1}] {m.name}
						</span>
					))}
				</div>
			</div>
			{placement?.greeting && (
				<p className='mb-2 text-slate-300'>"{placement.greeting}"</p>
			)}
			<p className='mb-2 text-xs text-slate-300'>
				Total Character Class Points:{' '}
				<span className='font-bold text-amber-300'>{points}</span> •{' '}
				{character.name}, level {levelText(character)}
			</p>

			{rows.length === 0 ? (
				<p className='text-slate-300'>Nothing is taught here.</p>
			) : (
				<ul>
					{rows.map((r, i) => (
						<Fragment key={r.id}>
							{r.kind !== rows[i - 1]?.kind && (
								<li className='mt-2 text-xs font-bold tracking-widest text-amber-500 uppercase'>
									{r.kind === 'class'
										? 'Classes'
										: `Skills • ${character.name} has ${Math.floor(wealth(character) / CURRENCY_VALUES.gold)} gold`}
								</li>
							)}
							<li
								className={cn(
									'flex gap-3 px-1',
									r.refusal ? 'text-slate-500' : 'text-slate-300',
									i === at && 'bg-amber-950/60',
									i === at && !r.refusal && 'text-amber-300',
								)}
							>
								<span className='capitalize'>{r.name}</span>
								<span>{r.cost}</span>
								{r.refusal && <span>{r.refusal}</span>}
							</li>
						</Fragment>
					))}
				</ul>
			)}

			<p className='mt-2 h-4 text-xs font-bold text-rose-400'>{message}</p>
			<p className='text-xs text-yellow-400'>
				[↑/↓] Select • [ENTER] Take or buy • [1-{members.length}] Character •
				[ESC] Leave
			</p>
		</div>
	)
}
