import { useEffect, useMemo, useState } from 'react'
import type { MerchantDef, RoomType } from '@shared/types'
import { ROOMS } from '@/constants'
import { inputManager, tradeEngine } from '@/engine'
import { useContentStore } from '@/store/useContentStore'
import { useGameStore } from '@/store/useGameStore'
import { cn, currencyText, unitPrice, type Price } from '@/utils'

// The innkeeper's menu ([Merchants 7]): opened by talking to an innkeeper. (R)ent
// a room to rest the party for the night, or (M)anage the party: a member can
// stay at this inn, and anyone waiting here can rejoin while the party has
// room. 1-9 picks the character who pays, (P) pools everyone's coins onto them.

type Mode = 'main' | 'rent' | 'party'

const priceText = (p: Price | undefined) =>
	p ? `${p.amount} ${p.currency}` : '—'

export const InnMenu = () => {
	const inn = useGameStore((state) => state.inn)
	const party = useGameStore((state) => state.party)
	const partyLimit = useGameStore((state) => state.partyLimit)
	const rosters = useGameStore((state) => state.innRosters)
	const placement = useGameStore((state) => {
		if (!state.inn) return undefined
		for (const stack of Object.values(state.runtimePlacements)) {
			const found = stack?.find((p) => p.uid === state.inn?.uid)
			if (found) return found
		}
		return undefined
	})
	const entities = useContentStore((state) => state.entities)

	const [mode, setMode] = useState<Mode>('main')
	const [charIndex, setCharIndex] = useState(0)
	const [cursor, setCursor] = useState(0)
	const [confirming, setConfirming] = useState(false)
	const [message, setMessage] = useState('')

	const members = useMemo(
		() => [...party].sort((a, b) => a.order - b.order),
		[party],
	)
	const waiting = useMemo(
		() => (inn ? (rosters[inn.uid] ?? []) : []),
		[inn, rosters],
	)
	const character = members[Math.min(charIndex, members.length - 1)]
	const innkeeper = placement
		? (entities.get(placement.defId) as MerchantDef | undefined)
		: undefined
	const rooms: { room: RoomType; label: string; price: Price | undefined }[] = (
		placement?.rooms ?? []
	).map((room) => ({
		room,
		label: ROOMS[room].label,
		price: unitPrice({ value: ROOMS[room].price }, placement?.priceAdjustment),
	}))
	// The party first, then those waiting here.
	const people = useMemo(
		() => [
			...members.map((c) => ({ c, inParty: true })),
			...waiting.map((c) => ({ c, inParty: false })),
		],
		[members, waiting],
	)
	const listLength = mode === 'rent' ? rooms.length : people.length
	const at = Math.min(cursor, Math.max(0, listLength - 1))

	useEffect(() => {
		if (!inn || !character) return
		// The latest handler runs first and takes every key while the menu is open.
		const unbind = inputManager.registerHandler((key) => {
			const k = key.length === 1 ? key.toLowerCase() : key
			if (confirming) {
				if (k === 'y' || k === 'Enter') {
					const result = tradeEngine.rent(character.id, rooms[at].room)
					if ('problem' in result) {
						setMessage(result.problem)
						setConfirming(false)
					}
				} else if (k === 'n' || k === 'Escape') {
					setConfirming(false)
					setMessage('No room rented.')
				}
				return true
			}
			if (k === 'Escape') {
				if (mode === 'main') tradeEngine.closeInn()
				else {
					setMode('main')
					setMessage('')
				}
			} else if (mode === 'main' && k === 'r') {
				setMode('rent')
				setCursor(0)
				setMessage(rooms.length === 0 ? 'No rooms are offered.' : '')
			} else if (mode === 'main' && k === 'm') {
				setMode('party')
				setCursor(0)
				setMessage('')
			} else if (k === 'p') {
				tradeEngine.pool(character.id)
				setMessage(`${character.name} now holds everyone's coins.`)
			} else if (/^[1-9]$/.test(k) && Number(k) <= members.length) {
				setCharIndex(Number(k) - 1)
				setMessage('')
			} else if (k === 'ArrowUp' && mode !== 'main') {
				setCursor((c) => Math.max(0, c - 1))
			} else if (k === 'ArrowDown' && mode !== 'main') {
				setCursor((c) => Math.min(listLength - 1, c + 1))
			} else if (k === 'Enter' && mode === 'rent' && rooms[at]) {
				setConfirming(true)
			} else if (k === 'Enter' && mode === 'party' && people[at]) {
				const { c, inParty } = people[at]
				const result = inParty
					? tradeEngine.leaveParty(c.id)
					: tradeEngine.joinParty(c.id)
				setMessage(
					'problem' in result
						? result.problem
						: inParty
							? `${c.name} stays at the inn.`
							: `${c.name} joins the party.`,
				)
			}
			return true
		})
		return () => unbind()
	}, [inn, character, members, mode, rooms, people, at, listLength, confirming])

	if (!inn || !character) return null
	const coins = currencyText(character.currency ?? {})

	return (
		<div className='fixed inset-x-3 bottom-3 z-40 max-h-[55vh] overflow-y-auto rounded border-2 border-amber-500 bg-slate-900 p-4 font-mono text-sm shadow-2xl'>
			<div className='mb-2 flex flex-wrap items-baseline justify-between gap-2'>
				<h4 className='text-xs font-bold tracking-widest text-amber-500 uppercase'>
					{innkeeper?.name ?? 'Innkeeper'} ·{' '}
					{mode === 'main'
						? 'Inn'
						: mode === 'rent'
							? 'Rent a room'
							: `Party (${members.length}/${partyLimit})`}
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
					"Welcome. A room for the night, or a change of company?"
				</p>
			)}
			{mode === 'rent' &&
				(rooms.length === 0 ? (
					<p className='py-2 text-slate-300'>No rooms are offered.</p>
				) : (
					<table className='w-full text-left'>
						<thead className='text-xs text-slate-300'>
							<tr>
								<th className='pr-3 font-normal'>Room</th>
								<th className='font-normal'>Price for the night</th>
							</tr>
						</thead>
						<tbody>
							{rooms.map((r, i) => (
								<tr
									key={r.room}
									className={
										i === at
											? 'bg-amber-950/60 text-amber-300'
											: 'text-slate-300'
									}
								>
									<td className='pr-3'>{r.label}</td>
									<td className='uppercase'>{priceText(r.price)}</td>
								</tr>
							))}
						</tbody>
					</table>
				))}
			{mode === 'party' && (
				<ul className='space-y-0.5'>
					{people.map(({ c, inParty }, i) => (
						<li
							key={c.id}
							className={cn(
								'flex justify-between px-1',
								i === at ? 'bg-amber-950/60 text-amber-300' : 'text-slate-300',
							)}
						>
							<span>{c.name}</span>
							<span className='text-xs text-slate-300'>
								{inParty ? 'In the party' : 'Waiting here'}
							</span>
						</li>
					))}
				</ul>
			)}

			<p className='mt-2 h-4 text-xs font-bold text-rose-400'>{message}</p>
			<p className='text-xs text-yellow-400'>
				{mode === 'main'
					? '[R]ent a room • [M]anage party • [P]ool coins • [1-9] Character • [ESC] Leave'
					: mode === 'rent'
						? '[↑/↓] Select • [ENTER] Rent • [P]ool coins • [1-9] Character • [ESC] Back'
						: '[↑/↓] Select • [ENTER] Stay here / Join • [ESC] Back'}
			</p>

			{confirming && rooms[at] && (
				<div className='fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-6'>
					<div className='w-full max-w-xs space-y-3 rounded border border-amber-500 bg-slate-900 p-5 shadow-2xl'>
						<p className='text-slate-300'>
							Rent the {rooms[at].label.toLowerCase()} for{' '}
							<span className='font-bold text-amber-300 uppercase'>
								{priceText(rooms[at].price)}
							</span>
							? The party rests for 8 hours.
						</p>
						<p className='text-xs text-slate-300'>{character.name} pays.</p>
						<p className='text-xs text-yellow-400'>[Y] Rent • [N] Not now</p>
					</div>
				</div>
			)}
		</div>
	)
}
