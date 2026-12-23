import type { Currency, DrinkType, MealType, RoomType } from '@shared/types'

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

// Copies of the tools' `DRINKS` and `MEALS` (lib/constants/merchants.ts,
// DATA-MODEL.md 24.4): the shared types are types-only. Keep them in step.
// Drinks are alcohol only; neither does anything yet.
export const DRINKS: Record<
	DrinkType,
	{ label: string; price: { amount: number; currency: Currency } }
> = {
	beer: { label: 'Beer', price: { amount: 2, currency: 'copper' } },
	ale: { label: 'Ale', price: { amount: 3, currency: 'copper' } },
	mead: { label: 'Mead', price: { amount: 1, currency: 'silver' } },
	wine: { label: 'Wine', price: { amount: 2, currency: 'silver' } },
	spirits: { label: 'Spirits', price: { amount: 5, currency: 'silver' } },
}

export const MEALS: Record<
	MealType,
	{ label: string; price: { amount: number; currency: Currency } }
> = {
	peasant: {
		label: "Peasant's bowl",
		price: { amount: 2, currency: 'copper' },
	},
	plain: { label: 'Plain meal', price: { amount: 1, currency: 'silver' } },
	hearty: { label: 'Hearty meal', price: { amount: 3, currency: 'silver' } },
	fine: { label: 'Fine dining', price: { amount: 2, currency: 'gold' } },
}
