import { PanelHeader } from '@/components/ui/PanelHeader'
import { useGameStore } from '@/store/useGameStore'
import { dayOf } from '@/utils'

/** The time above the event log, as a day count ([Time 3]). */
export const DayCounter = () => {
	const minutes = useGameStore((state) => state.minutes)
	return <PanelHeader title={`Day ${dayOf(minutes)}`} />
}
