import { useEffect, useState } from 'react'
import type { CharacterClass, Race } from '@shared/types'
import { AttributeAllocator } from '@/components/characterCreation/CharacterAttributesStep'
import { CharacterPreviewPanel } from '@/components/characterCreation/CharacterPreviewPanel'
import { KEEP_BONUS_POINTS, RESET_POINTS, RESET_STAT } from '@/constants'
import { inputManager } from '@/engine'
import type { Attributes, PlayerCharacter } from '@/types'
import {
	attributeSpread,
	type AttributeOfferMode,
	type AttributeSpread,
} from '@/utils'

// The one-time offer made with a PC's first class ([Trainers 5]): keep the
// attributes and add points, or reset them. The points are spent on the same
// screen as in character creation. Backing out leaves the character without
// the class.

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

	useEffect(() => {
		// The point screen takes the keys once keep or reset is chosen.
		if (spread) return
		const choose = (mode: AttributeOfferMode) =>
			setSpread(attributeSpread(mode, character.attributes, race, taken))

		const unbind = inputManager.registerHandler((key) => {
			const k = key.toLowerCase()
			if (k === 'escape') onCancel()
			else if (k === 'k') choose('keep')
			else if (k === 'r') choose('reset')
			return true
		})
		return () => unbind()
	}, [character, race, taken, spread, onCancel])

	if (spread) {
		return (
			<div className='fixed inset-0 z-50 flex flex-col items-center justify-center overflow-y-auto border-4 border-slate-800 bg-slate-950 p-8 font-mono text-slate-100'>
				<div className='mb-8 text-center'>
					<h1 className='text-3xl font-extrabold tracking-wider text-amber-500 uppercase'>
						{character.name} becomes a {taken.name}
					</h1>
					<p className='mt-1 text-xs text-slate-500 uppercase'>Attributes</p>
				</div>
				<div className='flex w-full max-w-4xl items-start justify-center space-x-8'>
					<CharacterPreviewPanel
						character={{ ...character, attributes: spread.values }}
					/>
					<div className='max-w-md flex-1 pt-2'>
						<AttributeAllocator
							values={spread.values}
							min={spread.min}
							max={spread.max}
							total={spread.total}
							continueLabel='Confirm'
							onChange={(values) => setSpread({ ...spread, values })}
							onContinue={() => onConfirm(spread.values)}
							onBack={() => setSpread(null)}
							onCancel={onCancel}
						/>
					</div>
				</div>
			</div>
		)
	}

	return (
		<div className='fixed inset-x-3 bottom-3 z-40 max-h-[55vh] overflow-y-auto rounded border-2 border-amber-500 bg-slate-900 p-4 font-mono text-sm shadow-2xl'>
			<h4 className='mb-2 text-xs font-bold tracking-widest text-amber-500 uppercase'>
				{character.name} becomes a {taken.name}
			</h4>
			<p className='text-slate-300'>
				[K] Keep your attributes and add {KEEP_BONUS_POINTS} points
			</p>
			<p className='text-slate-300'>
				[R] Reset them all to {RESET_STAT} and spend {RESET_POINTS} points
			</p>
			<p className='mt-2 text-xs text-yellow-400'>[ESC] Back</p>
		</div>
	)
}
