import type { CellKey, Placement } from '@shared/types'
import type { RuntimePlacement, ZoneChanges } from '@/types'
import type { PlacementMap } from '@/utils/placements'

// What a save keeps of a zone, and how it goes back on top of today's zone
// (tools DATA-MODEL.md 25.2). Everything is matched by placement `uid`. Both
// functions leave their arguments alone.

const entries = (placements: PlacementMap) =>
	Object.entries(placements) as [CellKey, RuntimePlacement[]][]

/** The player's changes: the zone as authored against its runtime copy. */
export const zoneChanges = (
	authored: PlacementMap,
	runtime: PlacementMap,
): ZoneChanges => {
	const authoredUids = new Set(
		entries(authored).flatMap(([, stack]) => stack.map((p) => p.uid)),
	)
	const present = new Set<string>()
	const changes: ZoneChanges = { removed: [], placed: [], altLook: [] }

	for (const [cell, stack] of entries(runtime)) {
		const order = (authored[cell] ?? []).map((p) => p.uid)
		// A thing is where it was authored while it, and everything under it,
		// is in this cell in the authored order. From the first that isn't, the
		// rest of the stack was put there.
		let last = -1
		let untouched = true
		for (const placement of stack) {
			const { isAltLook, ...plain } = placement
			const { uid } = plain
			present.add(uid)
			if (isAltLook) changes.altLook.push(uid)
			const index = order.indexOf(uid)
			untouched &&= index > last
			if (untouched) {
				last = index
				continue
			}
			changes.placed.push(
				authoredUids.has(uid)
					? { cell, uid }
					: { cell, uid, added: structuredClone(plain) },
			)
		}
	}
	changes.removed = [...authoredUids].filter((uid) => !present.has(uid))
	return changes
}

/**
 * Today's zone with the player's changes on top. A change to something the
 * designer has since deleted is ignored.
 */
export const applyZoneChanges = (
	authored: PlacementMap,
	changes: ZoneChanges,
): PlacementMap => {
	const today = structuredClone(authored)
	const byUid = new Map<string, Placement>(
		entries(today).flatMap(([, stack]) => stack.map((p) => [p.uid, p])),
	)
	const lifted = new Set([
		...changes.removed,
		...changes.placed.map((p) => p.uid),
	])
	const merged: Partial<Record<CellKey, RuntimePlacement[]>> = {}
	for (const [cell, stack] of entries(today)) {
		merged[cell] = stack.filter((p) => !lifted.has(p.uid))
	}
	for (const { cell, uid, added } of changes.placed) {
		const placement = added ? structuredClone(added) : byUid.get(uid)
		if (placement) (merged[cell] ??= []).push(placement)
	}

	const altLook = new Set(changes.altLook)
	for (const [cell, stack] of entries(merged)) {
		if (stack.length === 0) delete merged[cell]
		else {
			merged[cell] = stack.map((p): RuntimePlacement =>
				altLook.has(p.uid) ? { ...p, isAltLook: true } : p,
			)
		}
	}
	return merged
}
