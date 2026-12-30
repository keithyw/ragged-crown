import { STATUS_ABBR, STATUS_LABEL, TEXT } from '@/constants'
import { useContentStore } from '@/store/useContentStore'
import type { PlayerCharacter } from '@/types'
import {
	cn,
	classNames,
	isReadyToLevel,
	levelText,
	raceName,
	statusesOf,
} from '@/utils'

/** More than this and the rest collapse into a +N. */
const MAX_STATUS_CHIPS = 2

interface CharacterCardProps {
	playerCharacter: PlayerCharacter
	/** Place in the party, from 1. */
	position: number
}

export const CharacterCard = ({
	playerCharacter,
	position,
}: CharacterCardProps) => {
	const { name, raceId, hp, sp, statuses } = playerCharacter
	const races = useContentStore((state) => state.races)
	const classes = useContentStore((state) => state.classes)
	const charClass = classNames(classes, playerCharacter)

	const shown = statusesOf({ hp, statuses })
	const hpPercent = Math.max(0, Math.min(100, (hp.current / hp.max) * 100))
	const spPercent =
		sp.max > 0 ? Math.max(0, Math.min(100, (sp.current / sp.max) * 100)) : 0

	return (
		<div className='flex flex-col gap-1.5 rounded border border-slate-800 bg-slate-900 p-2 text-slate-200'>
			{/* Top Bar: Order, Name, Class/Race */}
			<div className='flex flex-wrap items-center justify-between gap-x-2'>
				<div className='flex min-w-0 items-center gap-1.5'>
					<span
						className={cn(
							TEXT.monoBadge,
							'rounded bg-slate-800 px-1 py-0.5 text-amber-400',
						)}
					>
						#{position}
					</span>
					<span className='truncate text-xs font-semibold text-slate-100'>
						{name}
					</span>
					{isReadyToLevel(classes, playerCharacter) && (
						<span className='shrink-0 text-xs font-bold text-amber-400'>
							(+)
						</span>
					)}
				</div>
				<span className='font-mono text-[10px] text-slate-400 capitalize'>
					Lvl {levelText(playerCharacter)} {raceName(races, raceId)} {charClass}
				</span>
			</div>

			{/* Main Content Row: Portrait Placeholder + Bars */}
			<div className='flex items-center gap-2'>
				{/* Class/Portrait Icon Placeholder */}
				<div className='flex h-9 w-9 shrink-0 items-center justify-center rounded border border-slate-800 bg-slate-950 font-mono text-xs font-bold text-slate-500 uppercase select-none'>
					{charClass ? charClass.slice(0, 3) : 'N/C'}
				</div>

				{/* Resource Gauges */}
				<div className='flex-1 space-y-1 font-mono text-[10px]'>
					{/* Health Bar */}
					<div>
						<div className='mb-0.5 flex justify-between text-slate-400'>
							<span>HP</span>
							<span
								className={
									hp.current < hp.max * 0.3 ? 'font-bold text-red-400' : ''
								}
							>
								{hp.current}/{hp.max}
							</span>
						</div>
						<div className='h-1.5 w-full overflow-hidden rounded-full bg-slate-950'>
							<div
								className={cn(
									'h-full transition-all duration-300',
									hpPercent > 50
										? 'bg-emerald-500'
										: hpPercent > 25
											? 'bg-amber-500'
											: 'bg-red-500',
								)}
								style={{ width: `${hpPercent}%` }}
							/>
						</div>
					</div>

					{/* Spell Points Bar (Only if max > 0) */}
					{sp.max > 0 && (
						<div>
							<div className='mb-0.5 flex justify-between text-slate-400'>
								<span>SP</span>
								<span>
									{sp.current}/{sp.max}
								</span>
							</div>
							<div className='h-1.5 w-full overflow-hidden rounded-full bg-slate-950'>
								<div
									className='h-full bg-cyan-500 transition-all duration-300'
									style={{ width: `${spPercent}%` }}
								/>
							</div>
						</div>
					)}
				</div>
			</div>

			{/* Statuses: abbreviated, and capped so the card stays small. The
			    character sheet lists them all ([Combat 21]). */}
			{shown.length > 0 && (
				<div className='mt-0.5 flex flex-wrap gap-1'>
					{shown.slice(0, MAX_STATUS_CHIPS).map((status) => (
						<span
							key={status}
							title={STATUS_LABEL[status]}
							className='rounded border border-red-800/50 bg-red-950/80 px-1 font-mono text-[9px] text-red-400 uppercase'
						>
							{STATUS_ABBR[status]}
						</span>
					))}
					{shown.length > MAX_STATUS_CHIPS && (
						<span className='font-mono text-[9px] text-red-400'>
							+{shown.length - MAX_STATUS_CHIPS}
						</span>
					)}
				</div>
			)}
		</div>
	)
}
