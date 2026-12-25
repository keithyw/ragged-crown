import { useEffect, useMemo, useState } from 'react'
import type { DrinkType, MealType, MerchantDef } from '@shared/types'
import { DRINKS, MEALS } from '@/constants'
import { inputManager, tradeEngine } from '@/engine'
import { useContentStore } from '@/store/useContentStore'
import { useGameStore } from '@/store/useGameStore'
import { cn, currencyText, unitPrice, type Price } from '@/utils'

// The barkeep's menu ([Merchants 8]): opened by talking to a barkeep. (D)rinks
// and (M)eals are bought with Enter and do nothing yet; (R)umors lists titles
// with a price, and buying one shows its full text. 1-9 picks the character who
// pays, (P) pools everyone's coins onto them.

type Mode = 'main' | 'drinks' | 'meals' | 'rumors'

interface Row {
	key: string
	label: string
	price: Price | undefined
	heard?: boolean
}

const priceText = (p: Price | undefined) =>
	p ? `${p.amount} ${p.currency}` : 'Free'

export const TavernMenu = () => {
	const tavern = useGameStore((state) => state.tavern)
	const party = useGameStore((state) => state.party)
	const heardRumors = useGameStore((state) => state.heardRumors)
	const placement = useGameStore((state) => {
		if (!state.tavern) return undefined
		for (const stack of Object.values(state.runtimePlacements)) {
			const found = stack?.find((p) => p.uid === state.tavern?.uid)
			if (found) return found
		}
		return undefined
	})
	const entities = useContentStore((state) => state.entities)

	const [mode, setMode] = useState<Mode>('main')
	const [charIndex, setCharIndex] = useState(0)
	const [cursor, setCursor] = useState(0)
	const [message, setMessage] = useState('')
	const [rumorText, setRumorText] = useState('')

	const members = useMemo(
		() => [...party].sort((a, b) => a.order - b.order),
		[party],
	)
	const character = members[Math.min(charIndex, members.length - 1)]
	const barkeep = placement
		? (entities.get(placement.defId) as MerchantDef | undefined)
		: undefined
	const adjustment = placement?.priceAdjustment

	const rows: Row[] = useMemo(() => {
		if (!placement) return []
		if (mode === 'drinks') {
			return (placement.drinks ?? []).map((d) => ({
				key: d,
				label: DRINKS[d].label,
				price: unitPrice({ value: DRINKS[d].price }, adjustment),
			}))
		}
		if (mode === 'meals') {
			return (placement.meals ?? []).map((m) => ({
				key: m,
				label: MEALS[m].label,
				price: unitPrice({ value: MEALS[m].price }, adjustment),
			}))
		}
		if (mode === 'rumors') {
			const heard = tavern ? (heardRumors[tavern.uid] ?? []) : []
			return (placement.rumors ?? []).map((r) => ({
				key: r.uid,
				label: r.title,
				price: r.price,
				heard: heard.includes(r.uid),
			}))
		}
		return []
	}, [placement, mode, adjustment, tavern, heardRumors])
	const at = Math.min(cursor, Math.max(0, rows.length - 1))

	useEffect(() => {
		if (!tavern || !character) return
		const unbind = inputManager.registerHandler((key) => {
			const k = key.length === 1 ? key.toLowerCase() : key
			if (k === 'Escape') {
				if (mode === 'main') tradeEngine.closeTavern()
				else {
					setMode('main')
					setMessage('')
					setRumorText('')
				}
			} else if (mode === 'main' && (k === 'd' || k === 'm' || k === 'r')) {
				const next = k === 'd' ? 'drinks' : k === 'm' ? 'meals' : 'rumors'
				const count =
					(k === 'd'
						? placement?.drinks
						: k === 'm'
							? placement?.meals
							: placement?.rumors
					)?.length ?? 0
				setMode(next)
				setCursor(0)
				setRumorText('')
				setMessage(count === 0 ? 'Nothing is offered.' : '')
			} else if (k === 'p') {
				tradeEngine.pool(character.id)
				setMessage(`${character.name} now holds everyone's coins.`)
			} else if (/^[1-9]$/.test(k) && Number(k) <= members.length) {
				setCharIndex(Number(k) - 1)
				setMessage('')
			} else if (k === 'ArrowUp' && mode !== 'main') {
				setCursor((c) => Math.max(0, c - 1))
			} else if (k === 'ArrowDown' && mode !== 'main') {
				setCursor((c) => Math.min(rows.length - 1, c + 1))
			} else if (k === 'Enter' && mode !== 'main' && rows[at]) {
				if (mode === 'rumors') {
					const result = tradeEngine.buyRumor(character.id, rows[at].key)
					if ('problem' in result) {
						setMessage(result.problem)
						setRumorText('')
					} else {
						setMessage('')
						setRumorText(result.text)
					}
				} else {
					const result = tradeEngine.buyServing(
						character.id,
						mode === 'drinks' ? 'drink' : 'meal',
						rows[at].key as DrinkType | MealType,
					)
					setMessage(
						'problem' in result ? result.problem : `${rows[at].label} bought.`,
					)
				}
			}
			return true
		})
		return () => unbind()
	}, [tavern, character, members, mode, rows, at, placement])

	if (!tavern || !character) return null
	const coins = currencyText(character.currency ?? {})
	const title =
		mode === 'main'
			? 'Tavern'
			: mode === 'drinks'
				? 'Drinks'
				: mode === 'meals'
					? 'Meals'
					: 'Rumormill'

	return (
		<div className='fixed inset-x-3 bottom-3 z-40 max-h-[55vh] overflow-y-auto rounded border-2 border-amber-500 bg-slate-900 p-4 font-mono text-sm shadow-2xl'>
			<div className='mb-2 flex flex-wrap items-baseline justify-between gap-2'>
				<h4 className='text-xs font-bold tracking-widest text-amber-500 uppercase'>
					{barkeep?.name ?? 'Barkeep'} · {title}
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
			<p className='mb-2 text-xs text-slate-300'>
				{character.name} holds:{' '}
				<span className='font-bold text-amber-300'>{coins || 'no coins'}</span>
			</p>

			{mode === 'main' && (
				<p className='py-2 text-slate-300'>
					"Something to drink or eat? Or have you come for the talk of the
					town?"
				</p>
			)}
			{mode !== 'main' && rows.length > 0 && (
				<table className='w-full text-left'>
					<thead className='text-xs text-slate-300'>
						<tr>
							<th className='pr-3 font-normal'>
								{mode === 'rumors' ? 'Rumor' : 'Item'}
							</th>
							<th className='font-normal'>Price</th>
						</tr>
					</thead>
					<tbody>
						{rows.map((r, i) => (
							<tr
								key={r.key}
								className={
									i === at ? 'bg-amber-950/60 text-amber-300' : 'text-slate-300'
								}
							>
								<td className='pr-3'>
									{r.label}
									{r.heard && (
										<span className='text-xs text-slate-300'> (heard)</span>
									)}
								</td>
								<td className='uppercase'>
									{r.heard ? '—' : priceText(r.price)}
								</td>
							</tr>
						))}
					</tbody>
				</table>
			)}
			{rumorText && (
				<p className='mt-3 rounded border border-amber-700 bg-slate-950 p-3 text-slate-200'>
					{rumorText}
				</p>
			)}

			<p className='mt-2 h-4 text-xs font-bold text-rose-400'>{message}</p>
			<p className='text-xs text-yellow-400'>
				{mode === 'main'
					? `[D]rinks • [M]eals • [R]umormill • [P]ool coins • [1-${members.length}] Character • [ESC] Leave`
					: mode === 'rumors'
						? `[↑/↓] Select • [ENTER] Hear it • [P]ool coins • [1-${members.length}] Character • [ESC] Back`
						: `[↑/↓] Select • [ENTER] Buy • [P]ool coins • [1-${members.length}] Character • [ESC] Back`}
			</p>
		</div>
	)
}
