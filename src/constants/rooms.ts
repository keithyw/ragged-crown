import type { Currency, RoomType } from '@shared/types'

// A copy of the tools' `ROOMS` (lib/constants/merchants.ts, DATA-MODEL.md
// 24.3): the shared types are types-only, so the values can't be imported.
// Keep them in step with the tools. Each room's base price, in one currency.
export const ROOMS: Record<
	RoomType,
	{ label: string; price: { amount: number; currency: Currency } }
> = {
	barn: { label: 'Barn', price: { amount: 5, currency: 'silver' } },
	standard: { label: 'Standard room', price: { amount: 3, currency: 'gold' } },
	suite: { label: 'Suite', price: { amount: 2, currency: 'platinum' } },
}

/**
 * How many characters the party may hold: its party points, which will become
 * a global flag raised by quests (tools DATA-MODEL.md 24.3). 4 for now.
 */
export const STARTING_PARTY_LIMIT = 4
