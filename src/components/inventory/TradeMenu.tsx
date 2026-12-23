import { useEffect, useMemo, useState } from 'react'
import type { MerchantDef } from '@shared/types'
import { CURRENCY_VALUES } from '@/constants'
import { inputManager, tradeEngine } from '@/engine'
import { useContentStore } from '@/store/useContentStore'
import { useGameStore } from '@/store/useGameStore'
import {
	cn,
	currencyText,
	qualifiedName,
	sellableEntries,
	unitPrice,
	type Price,
} from '@/utils'

// The trade menu ([Merchants 6]): opened by talking to a merchant, it lists the
// stock to buy or the pack to sell. 1-9 picks the character who trades, (B)uy
// and (S)ell switch the list, (P) pools everyone's coins onto the active
// character. A sale asks for confirmation before anything leaves the pack.

type Step = 'browse' | 'quantity' | 'confirm'

interface Row {
	uid: string
	name: string
	quantity: number
	unit: Price | undefined
	// Buying: why it can't be bought right now, if so.
	blocked?: string
}

const priceText = (p: Price | undefined, times = 1) =>
	p ? `${p.amount * times} ${p.currency}` : '—'

export const TradeMenu = () => {
	const trade = useGameStore((state) => state.trade)
	const party = useGameStore((state) => state.party)
	const runtime = useGameStore((state) =>
		trade ? state.merchantRuntimes[trade.uid] : undefined,
	)
	const placement = useGameStore((state) => {
		if (!trade) return undefined
		for (const stack of Object.values(state.runtimePlacements)) {
			const found = stack?.find((p) => p.uid === trade.uid)
			if (found) return found
		}
		return undefined
	})
	const items = useContentStore((state) => state.items)
	const entities = useContentStore((state) => state.entities)

	const [mode, setMode] = useState<'buy' | 'sell'>('buy')
	const [charIndex, setCharIndex] = useState(0)
	const [cursor, setCursor] = useState(0)
	const [step, setStep] = useState<Step>('browse')
	const [typed, setTyped] = useState('')
	const [quantity, setQuantity] = useState(1)
	const [message, setMessage] = useState('')

	const members = useMemo(
		() => [...party].sort((a, b) => a.order - b.order),
		[party],
	)
	const character = members[charIndex]
	const merchant = placement
		? (entities.get(placement.defId) as MerchantDef | undefined)
		: undefined
	const adjustment = placement?.priceAdjustment

	const rows: Row[] = useMemo(() => {
		if (!character) return []
		if (mode === 'buy') {
			return (runtime?.stock ?? []).map((l) => {
				const def = items.get(l.itemId)
				const unit = def ? unitPrice(def, adjustment) : undefined
				return {
					uid: l.uid,
					name: def ? qualifiedName(def.name, l.qualifiers) : '(missing item)',
					quantity: l.quantity,
					unit,
					blocked: !unit ? 'not for sale' : undefined,
				}
			})
		}
		return sellableEntries(character, items, merchant?.merchantType).map(
			(e) => {
				const def = items.get(e.itemId)
				return {
					uid: e.uid,
					name: def ? qualifiedName(def.name, e.qualifiers) : '(missing item)',
					quantity: e.quantity ?? 1,
					unit: def ? unitPrice(def, adjustment) : undefined,
				}
			},
		)
	}, [character, mode, runtime, items, adjustment, merchant])

	const row = rows[Math.min(cursor, Math.max(0, rows.length - 1))]
	const max = row?.quantity ?? 0

	useEffect(() => {
		if (!trade || !character) return
		// Buying goes through at once; a sale was confirmed first.
		const finish = (n: number) => {
			if (!character || !row) return
			const result =
				mode === 'buy'
					? tradeEngine.buy(character.id, row.uid, n)
					: tradeEngine.sell(character.id, row.uid, n)
			if ('problem' in result) {
				setMessage(result.problem)
			} else {
				setMessage(
					`${mode === 'buy' ? 'Bought' : 'Sold'} ${n} ${row.name} for ${priceText(row.unit, n)}.`,
				)
			}
			setStep('browse')
		}

		// The latest handler runs first and takes every key while the menu is open.
		const unbind = inputManager.registerHandler((key) => {
			const k = key.length === 1 ? key.toLowerCase() : key
			if (step === 'quantity') {
				if (k === 'Escape') {
					setStep('browse')
					setMessage('')
				} else if (/^[0-9]$/.test(k)) {
					setTyped((t) => (t + k).replace(/^0+/, ''))
				} else if (k === 'Backspace') {
					setTyped((t) => t.slice(0, -1))
				} else if (k === 'Enter') {
					const n = Number(typed)
					if (n < 1 || n > max) {
						setMessage(`Enter 1-${max}.`)
					} else if (mode === 'sell') {
						setQuantity(n)
						setStep('confirm')
						setMessage('')
					} else {
						finish(n)
					}
				}
				return true
			}
			if (step === 'confirm') {
				if (k === 'y' || k === 'Enter') finish(quantity)
				else if (k === 'n' || k === 'Escape') {
					setStep('browse')
					setMessage('Not sold.')
				}
				return true
			}
			// browse
			if (k === 'Escape') tradeEngine.close()
			else if (k === 'b') {
				setMode('buy')
				setCursor(0)
				setMessage('')
			} else if (k === 's') {
				setMode('sell')
				setCursor(0)
				setMessage('')
			} else if (k === 'p') {
				tradeEngine.pool(character.id)
				setMessage(`${character.name} now holds everyone's coins.`)
			} else if (/^[1-9]$/.test(k)) {
				if (Number(k) <= members.length) {
					setCharIndex(Number(k) - 1)
					setMessage('')
				}
			} else if (k === 'ArrowUp') setCursor((c) => Math.max(0, c - 1))
			else if (k === 'ArrowDown') {
				setCursor((c) => Math.min(rows.length - 1, c + 1))
			} else if (k === 'Enter' && row) {
				if (row.blocked) {
					setMessage(`That is ${row.blocked}.`)
				} else if (row.quantity > 1) {
					setTyped('')
					setStep('quantity')
					setMessage('')
				} else if (mode === 'sell') {
					setQuantity(1)
					setStep('confirm')
				} else {
					finish(1)
				}
			}
			return true
		})
		return () => unbind()
	}, [trade, character, members, step, mode, rows, row, typed, max, quantity])

	if (!trade || !character) return null
	const coins = currencyText(character.currency ?? {})

	return (
		<div className='fixed inset-x-3 bottom-3 z-40 max-h-[55vh] overflow-y-auto rounded border-2 border-amber-500 bg-slate-900 p-4 font-mono text-sm shadow-2xl'>
			<div className='mb-2 flex flex-wrap items-baseline justify-between gap-2'>
				<h4 className='text-xs font-bold tracking-widest text-amber-500 uppercase'>
					{merchant?.name ?? 'Merchant'} · {mode === 'buy' ? 'Buy' : 'Sell'}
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
				{mode === 'sell' && runtime && Number.isFinite(runtime.currency) && (
					<span className='text-slate-300'>
						{' '}
						· {merchant?.name ?? 'The merchant'} can pay up to{' '}
						{Math.floor(runtime.currency / CURRENCY_VALUES.gold)} gold more
					</span>
				)}
			</p>
			{rows.length === 0 ? (
				<p className='py-2 text-slate-300'>
					{mode === 'buy' ? 'Nothing is for sale.' : 'Nothing to sell.'}
				</p>
			) : (
				<table className='w-full text-left'>
					<thead className='text-xs text-slate-300'>
						<tr>
							<th className='pr-3 font-normal'>Item</th>
							<th className='pr-3 font-normal'>
								{mode === 'buy' ? 'Left' : 'Held'}
							</th>
							<th className='font-normal'>
								{mode === 'buy' ? 'Price each' : 'Pays each'}
							</th>
						</tr>
					</thead>
					<tbody>
						{rows.map((r, i) => (
							<tr
								key={r.uid}
								className={cn(
									i === Math.min(cursor, rows.length - 1)
										? 'bg-amber-950/60 text-amber-300'
										: r.blocked
											? 'text-slate-400'
											: 'text-slate-300',
								)}
							>
								<td className='pr-3'>{r.name}</td>
								<td className='pr-3'>{r.quantity}</td>
								<td className='uppercase'>{priceText(r.unit)}</td>
							</tr>
						))}
					</tbody>
				</table>
			)}
			<p className='mt-2 h-4 text-xs font-bold text-rose-400'>{message}</p>
			<p className='text-xs text-yellow-400'>
				[1-{members.length}] Character • [B]uy • [S]ell • [P]ool coins • [↑/↓]
				Select • [ENTER] Choose • [ESC] Leave
			</p>

			{step !== 'browse' && row && (
				<div className='fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-6'>
					<div className='w-full max-w-xs space-y-3 rounded border border-amber-500 bg-slate-900 p-5 shadow-2xl'>
						{step === 'quantity' ? (
							<>
								<p className='text-slate-300'>
									How many {row.name}? (1-{max})
								</p>
								<p className='rounded border border-slate-700 bg-slate-950 px-2 py-1 font-bold text-amber-300'>
									{typed}
									<span className='animate-pulse'>_</span>
								</p>
								<p className='text-xs text-yellow-400'>
									[0-9] Type • [ENTER] OK • [ESC] Back
								</p>
							</>
						) : (
							<>
								<p className='text-slate-300'>
									Sell {quantity} {row.name} for{' '}
									<span className='font-bold text-amber-300 uppercase'>
										{priceText(row.unit, quantity)}
									</span>
									?
								</p>
								<p className='text-xs text-slate-300'>
									{character.name} will no longer carry
									{quantity === max ? ' any' : ' those'}.
								</p>
								<p className='text-xs text-yellow-400'>
									[Y] Sell • [N] Keep it
								</p>
							</>
						)}
					</div>
				</div>
			)}
		</div>
	)
}
