import { useEffect, useState } from 'react'
import { inputManager } from '@/engine'

export interface MenuItem {
	label: string
	/** Struck through and marked "Locked"; choosing it still calls `onSelect`. */
	isDisabled?: boolean
	onSelect: () => void
}

interface MenuScreenProps {
	title: string
	subtitle: string
	options: MenuItem[]
	notice?: string | null
	/** A prompt is open over the menu: it takes no keys or clicks. */
	isBlocked?: boolean
	/** Escape, when the menu has somewhere to go back to. */
	onBack?: () => void
}

/** The title, numbered options and key guide of the main and inn menus. */
export const MenuScreen = ({
	title,
	subtitle,
	options,
	notice,
	isBlocked,
	onBack,
}: MenuScreenProps) => {
	const [selectedIndex, setSelectedIndex] = useState(0)

	useEffect(() => {
		if (isBlocked) return
		const unbind = inputManager.registerHandler((key, event) => {
			const k = key.toLowerCase()

			if (key === 'Escape' && onBack) {
				onBack()
				return true
			}

			// Arrow Navigation
			if (key === 'ArrowUp' || k === 'w') {
				setSelectedIndex((prev) => (prev - 1 + options.length) % options.length)
				return true
			}
			if (key === 'ArrowDown' || k === 's') {
				setSelectedIndex((prev) => (prev + 1) % options.length)
				return true
			}

			// Direct Number Keys
			const num = Number(key)
			if (Number.isInteger(num) && num >= 1 && num <= options.length) {
				event.preventDefault()
				setSelectedIndex(num - 1)
				options[num - 1].onSelect()
				return true
			}

			// Enter Selection
			if (key === 'Enter' || key === ' ') {
				// Or a button left focused by a click is clicked as well.
				event.preventDefault()
				options[selectedIndex].onSelect()
				return true
			}

			return false
		})

		return () => unbind()
	}, [selectedIndex, options, isBlocked, onBack])

	return (
		<div className='flex min-h-screen flex-col items-center justify-between border-4 border-slate-800 bg-slate-950 p-8 font-mono text-slate-100'>
			{/* Title Banner */}
			<div className='pt-8 text-center'>
				<h1 className='text-3xl font-extrabold tracking-wider text-amber-500 uppercase drop-shadow-md md:text-4xl'>
					{title}
				</h1>
				<p className='mt-1 text-xs tracking-widest text-slate-500 uppercase'>
					{subtitle}
				</p>
			</div>

			{/* Main Options Roster */}
			<div className='w-full max-w-md space-y-3'>
				{options.map((opt, idx) => {
					const isSelected = idx === selectedIndex

					return (
						<button
							key={opt.label}
							type='button'
							onClick={() => {
								if (isBlocked) return
								setSelectedIndex(idx)
								opt.onSelect()
							}}
							className={`flex w-full items-center justify-between rounded border p-3 text-left transition-all ${
								isSelected
									? 'border-amber-400 bg-amber-950/40 ring-1 ring-amber-400/50'
									: 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
							}`}
						>
							<div className='flex items-center space-x-3'>
								<span className='font-bold text-amber-500'>[{idx + 1}]</span>
								<span
									className={`font-semibold ${
										opt.isDisabled
											? 'text-slate-600 line-through'
											: isSelected
												? 'text-amber-300'
												: 'text-slate-200'
									}`}
								>
									{opt.label}
								</span>
							</div>

							{opt.isDisabled && (
								<span className='text-[10px] font-bold text-rose-500/80 uppercase'>
									Locked
								</span>
							)}
						</button>
					)
				})}

				{/* Notice Banner */}
				{notice && (
					<div className='mt-4 rounded border border-amber-500/30 bg-amber-950/20 p-2 text-center text-xs text-amber-300'>
						{notice}
					</div>
				)}
			</div>

			{/* Footer Guidance */}
			<div className='pb-6 text-center text-xs text-slate-500'>
				<p>Use [W/S] or [Arrow Keys] to navigate • [ENTER] to select</p>
				<p className='mt-1 text-[11px] text-slate-600'>
					Or press [1-{options.length}] for direct selection
					{onBack && ' • [ESC] to go back'}
				</p>
			</div>
		</div>
	)
}
