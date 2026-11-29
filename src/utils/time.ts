/** The game clock (tools DATA-MODEL.md 11): one action on the map is a minute. */
export const MINUTES_PER_DAY = 24 * 60
export const MINUTES_PER_YEAR = 365 * MINUTES_PER_DAY
/** How long a rest takes ([Time 7]). */
export const REST_MINUTES = 8 * 60

/** The day a clock reading falls on. A new game starts at minute 0 of day 1. */
export const dayOf = (minutes: number): number =>
	Math.floor(minutes / MINUTES_PER_DAY) + 1

/**
 * How many birthdays fall between two clock readings. Everyone shares one,
 * each time another 365 days have passed ([Time 10]).
 */
export const yearsBetween = (from: number, to: number): number =>
	Math.floor(to / MINUTES_PER_YEAR) - Math.floor(from / MINUTES_PER_YEAR)
