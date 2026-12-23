import type {
	CellKey,
	ItemDef,
	MerchantDef,
	ObjectDef,
	Placement,
	PortalDef,
	TileDef,
} from '@shared/types'
import type { StoredDoc } from '@/services/ContentSource'
import type { RuntimePlacement } from '@/types'

// Runtime helper, copied from the tools (`lib/utils/Zonegrid.ts`): the shared
// types are types only. "x,y", x first, no spaces; only build keys with this.
export const cellKey = (x: number, y: number): CellKey => `${x},${y}`

// Merchants have their own collection, but are kept with the entities in the
// content store: they sit on the map like objects and portals.
export type EntityDef = ObjectDef | PortalDef | MerchantDef
export type PlacedDef = EntityDef | ItemDef

/** The loaded defs, keyed by `_id` (see `useContentStore`). */
export interface DefLookup {
	tiles: Map<string, StoredDoc<TileDef>>
	items: Map<string, StoredDoc<ItemDef>>
	entities: Map<string, StoredDoc<EntityDef>>
}

/**
 * A placement's def: `defKind` picks the collection, `defId` the `_id`. One
 * switched to its second look reads as the def with `altLook` laid over it
 * (tools DATA-MODEL.md 14.2), so the map, look, sight and movement all follow.
 */
export const lookupPlacementDef = (
	defs: DefLookup,
	placement: Placement,
): StoredDoc<PlacedDef> | undefined => {
	// Weapons and armor are stored in `items` too.
	if (
		placement.defKind === 'item' ||
		placement.defKind === 'weapon' ||
		placement.defKind === 'armor'
	) {
		return defs.items.get(placement.defId)
	}
	const def = defs.entities.get(placement.defId)
	return (placement as RuntimePlacement).isAltLook && def?.kind === 'object'
		? { ...def, ...def.altLook }
		: def
}
