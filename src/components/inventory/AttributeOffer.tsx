import { useEffect, useState } from 'react'
import type { CharacterClass, Race } from '@shared/types'
import {
	DEFAULT_ATTRIBUTES,
	KEEP_BONUS_POINTS,
	RESET_POINTS,
	RESET_STAT,
} from '@/constants'
import { inputManager } from '@/engine'
import type { Attributes, PlayerCharacter } from '@/types'
import {
	attributeSpread,
	cn,
	type AttributeOfferMode,
	type AttributeSpread,
} from '@/utils'

// The one-time offer made with a PC's first class ([Trainers 5]): keep the
// attributes and add points, or reset them. Every point must be spent. Backing
// out leaves the character without the class.

const KEYS = Object.keys(DEFAULT_ATTRIBUTES) as (keyof Attributes)[]

interface AttributeOfferProps {
	character: PlayerCharacter
	race: Race | undefined
	// The class being taken.
	taken: CharacterClass
	onConfirm: (attributes: Attributes) => void
	onCancel: () => void
}

export const AttributeOffer = ({
	character,
	race,
	taken,
	onConfirm,
	onCancel,
}: AttributeOfferProps) => {
	// Null while keep or reset is being chosen.
	const [spread, setSpread] = useState<AttributeSpread | null>(null)
	const [cursor, setCursor] = useState(0)
	const [message, setMessage] = useState('')

	const remaining = spread
		? spread.total - KEYS.reduce((sum, key) => sum + spread.values[key], 0)
		: 0

	useEffect(() => {
		const choose = (mode: AttributeOfferMode) => {
			setSpread(attributeSpread(mode, character.attributes, race, taken))
			setCursor(0)
			setMessage('')
		}
		const change = (delta: number) => {
			if (!spread) return
			const key = KEYS[cursor]
			const value = spread.values[key] + delta
			if (delta > 0 && remaining <= 0) return setMessage('No points left.')
			if (value > spread.max[key]) {
				return setMessage(`The most ${key} can be is ${spread.max[key]}.`)
			}
			if (value < spread.min[key]) {
				return setMessage(`The least ${key} can be is ${spread.min[key]}.`)
			}
			setSpread({ ...spread, values: { ...spread.values, [key]: value } })
			setMessage('')
		}

		const unbind = inputManager.registerHandler((key) => {
			const k = key.length === 1 ? key.toLowerCase() : key
			if (!spread) {
				if (k === 'Escape') onCancel()
				else if (k === 'k') choose('keep')
				else if (k === 'r') choose('reset')
			} else if (k === 'Escape') {
				setSpread(null)
				setMessage('')
			} else if (k === 'ArrowUp') {
				setCursor((c) => Math.max(0, c - 1))
			} else if (k === 'ArrowDown') {
				setCursor((c) => Math.min(KEYS.length - 1, c + 1))
			} else if (k === 'ArrowLeft' || k === '-') {
				change(-1)
			} else if (k === 'ArrowRight' || k === '+') {
				change(1)
			} else if (k === 'Enter') {
				if (remaining === 0) onConfirm(spread.values)
				else setMessage(`Points left to spend: ${remaining}.`)
			}
			return true
		})
		return () => unbind()
	}, [character, race, taken, spread, cursor, remaining, onConfirm, onCancel])

	return (
		<div className='fixed inset-x-3 bottom-3 z-40 max-h-[55vh] overflow-y-auto rounded border-2 border-amber-500 bg-slate-900 p-4 font-mono text-sm shadow-2xl'>
			<h4 className='mb-2 text-xs font-bold tracking-widest text-amber-500 uppercase'>
				{character.name} becomes a {taken.name}
			</h4>
			{!spread ? (
				<>
					<p className='text-slate-300'>
						[K] Keep your attributes and add {KEEP_BONUS_POINTS} points
					</p>
					<p className='text-slate-300'>
						[R] Reset them all to {RESET_STAT} and spend {RESET_POINTS} points
					</p>
					<p className='mt-2 text-xs text-yellow-400'>[ESC] Back</p>
				</>
			) : (
				<>
					<p className='mb-2 text-xs text-slate-300'>
						Points left:{' '}
						<span className='font-bold text-amber-300'>{remaining}</span>
					</p>
					<ul>
						{KEYS.map((key, i) => (
							<li
								key={key}
								className={cn(
									'flex gap-3 px-1 text-slate-300',
									i === cursor && 'bg-amber-950/60 text-amber-300',
								)}
							>
								<span className='w-28 capitalize'>{key}</span>
								<span className='w-6 text-right'>{spread.values[key]}</span>
								<span className='text-slate-500'>
									{spread.min[key]} to {spread.max[key]}
								</span>
							</li>
						))}
					</ul>
					<p className='mt-2 h-4 text-xs font-bold text-rose-400'>{message}</p>
					<p className='text-xs text-yellow-400'>
						[↑/↓] Select • [←/→] Change • [ENTER] Confirm • [ESC] Back
					</p>
				</>
			)}
		</div>
	)
}
