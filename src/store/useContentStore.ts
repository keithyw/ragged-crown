import { create } from 'zustand'
import type {
	CharacterClass,
	ItemDef,
	LootDoc,
	MonsterDef,
	Race,
	TileDef,
} from '@shared/types'
import type { Sprite } from '@/types'
import { contentSource, type StoredDoc } from '@/services/ContentSource'
import type { EntityDef } from '@/utils/content'

type ById<T> = Map<string, StoredDoc<T>>

interface ContentStore {
	tiles: ById<TileDef>
	items: ById<ItemDef>
	sprites: ById<Sprite>
	/** Objects and portals share the `entities` collection. */
	entities: ById<EntityDef>
	monsters: ById<MonsterDef>
	/** Item pools and loot tables (DATA-MODEL.md 10), told apart by `kind`. */
	lootTables: ById<LootDoc>
	races: ById<Race>
	classes: ById<CharacterClass>
	isLoaded: boolean
	loadDefs: () => Promise<void>
}

const byId = <T>(docs: StoredDoc<T>[]): ById<T> =>
	new Map(docs.map((d) => [d._id, d]))

export const useContentStore = create<ContentStore>((set) => ({
	tiles: new Map(),
	items: new Map(),
	sprites: new Map(),
	entities: new Map(),
	monsters: new Map(),
	lootTables: new Map(),
	races: new Map(),
	classes: new Map(),
	isLoaded: false,
	loadDefs: async () => {
		const [
			tiles,
			items,
			entities,
			merchants,
			monsters,
			sprites,
			lootTables,
			races,
			classes,
		] = await Promise.all([
			contentSource.getAll<TileDef>('tile_defs'),
			contentSource.getAll<ItemDef>('items'),
			contentSource.getAll<EntityDef>('entities'),
			contentSource.getAll<EntityDef>('merchants'),
			contentSource.getAll<MonsterDef>('monsters'),
			contentSource.getAll<Sprite>('sprites'),
			contentSource.getAll<LootDoc>('loot_tables'),
			contentSource.getAll<Race>('races'),
			contentSource.getAll<CharacterClass>('classes'),
		])
		set({
			tiles: byId(tiles),
			items: byId(items),
			sprites: byId(sprites),
			// Objects, portals and merchants (a separate collection, one lookup).
			entities: byId([...entities, ...merchants]),
			monsters: byId(monsters),
			lootTables: byId(lootTables),
			races: byId(races),
			classes: byId(classes),
			isLoaded: true,
		})
	},
}))
