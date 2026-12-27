import { useContentStore } from '@/store/useContentStore'
import { useGameStore } from '@/store/useGameStore'
import { partyLightMinutes, partyLightRadius } from '@/utils'

interface PillProps {
	name: string
	minutes: number
	/** What the buff does, shown on hover. */
	effect: string
}

const Pill = ({ name, minutes, effect }: PillProps) => (
	<span
		title={effect}
		className='cursor-help rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-xs text-yellow-300'
	>
		{name} [{minutes}]
	</span>
)

/**
 * The buffs on the whole party, each with its minutes left ([Spells 10]).
 * Torches, lanterns and a spell's light are all one "Light".
 */
export const BuffBar = () => {
	const items = useContentStore((state) => state.items)
	const light = useGameStore((state) =>
		partyLightMinutes(state.party, items, state.partyLight),
	)
	const radius = useGameStore((state) =>
		partyLightRadius(state.party, items, state.partyLight),
	)
	const buff = useGameStore((state) => state.partyBuff)

	if (!light && !buff) return null

	// w-0 min-w-full: the pills wrap to the panel above and never widen it.
	return (
		<div className='flex w-0 min-w-full shrink-0 flex-wrap gap-1'>
			{light > 0 && (
				<Pill
					name='Light'
					minutes={light}
					effect={`In the dark, the party sees ${radius} squares each way`}
				/>
			)}
			{buff && (
				<Pill
					name={buff.name}
					minutes={buff.minutes}
					effect={`+${buff.toHit} to hit and +${buff.damage} damage on melee, shot and thrown attacks`}
				/>
			)}
		</div>
	)
}
