import { useContentStore } from '@/store/useContentStore'
import { useGameStore } from '@/store/useGameStore'
import { partyLightMinutes } from '@/utils'

const Pill = ({ name, minutes }: { name: string; minutes: number }) => (
	<span className='rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-xs text-yellow-300'>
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
	const buff = useGameStore((state) => state.partyBuff)

	if (!light && !buff) return null

	// w-0 min-w-full: the pills wrap to the panel above and never widen it.
	return (
		<div className='flex w-0 min-w-full shrink-0 flex-wrap gap-1'>
			{light > 0 && <Pill name='Light' minutes={light} />}
			{buff && <Pill name={buff.name} minutes={buff.minutes} />}
		</div>
	)
}
