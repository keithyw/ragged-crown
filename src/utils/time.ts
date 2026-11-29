/** The game clock (tools DATA-MODEL.md 11): one action on the map is a minute. */
export const MINUTES_PER_DAY = 24 * 60

/** The day a clock reading falls on. A new game starts at minute 0 of day 1. */
export const dayOf = (minutes: number): number =>
	Math.floor(minutes / MINUTES_PER_DAY) + 1
