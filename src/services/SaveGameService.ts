import { SAVED_GAMES_KEY } from '@/constants'
import type { SaveGame } from '@/types'
import { sameTitle } from '@/utils/savedGame'

export const SaveGameService = {
	getAll(): SaveGame[] {
		const data = localStorage.getItem(SAVED_GAMES_KEY)
		if (!data) return []
		return JSON.parse(data) as SaveGame[]
	},

	exists(title: string): boolean {
		return this.getAll().some((g) => sameTitle(g.title, title))
	},

	/** Adds the save, replacing one with the same title. Throws if it can't. */
	save(game: SaveGame): void {
		const others = this.getAll().filter((g) => !sameTitle(g.title, game.title))
		localStorage.setItem(SAVED_GAMES_KEY, JSON.stringify([...others, game]))
	},

	/** Removes the save with this title. Throws if it can't. */
	delete(title: string): void {
		const others = this.getAll().filter((g) => !sameTitle(g.title, title))
		localStorage.setItem(SAVED_GAMES_KEY, JSON.stringify(others))
	},
}
