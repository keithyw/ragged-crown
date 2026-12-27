import { PanelHeader } from '@/components/ui/PanelHeader'
import { useGameStore } from '@/store/useGameStore'
import { dayOf } from '@/utils'

/**
 * The time above the event log, as a day count ([Time 3]), with any buff on the
 * party ([Spells 9]).
 */
export const DayCounter = () => {
	const minutes = useGameStore((state) => state.minutes)
	const buff = useGameStore((state) => state.partyBuff)
	return (
		<>
			<PanelHeader title={`Day ${dayOf(minutes)}`} />
			{buff && (
				<p className='px-2 text-sm text-yellow-300'>
					{buff.name}: +{buff.toHit} to hit, +{buff.damage} damage (
					{buff.minutes} min)
				</p>
			)}
		</>
	)
}
