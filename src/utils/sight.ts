import type { CellKey, Placement, Zone } from '@shared/types'
import type { Position } from '@/types'
import { cellKey, lookupPlacementDef, type DefLookup } from './content'
import type { PlacementMap } from './placements'
import { NO_LIGHT_RADIUS } from '@/constants/map'

// Darkness, line of sight ([Game 34]) and fixed lights ([Game 35]), tools
// DATA-MODEL.md 13.1 to 13.3.

/** Whether a cell blocks sight: its terrain does, or anything in its stack. */
export const blocksViewAt = (
	zone: Zone,
	placements: PlacementMap,
	defs: DefLookup,
	{ x, y }: Position,
): boolean =>
	!!defs.tiles.get(zone.terrain[y]?.[x])?.blocksView ||
	(placements[cellKey(x, y)] ?? []).some((p) => {
		const def = lookupPlacementDef(defs, p)
		return def?.kind === 'object' && !!def.blocksView
	})

/** An exact fraction, so a cell on the edge of a shadow is never rounded off. */
interface Slope {
	num: number
	den: number
}

/** The slope to the near edge of a cell, seen from the origin. */
const edgeSlope = (depth: number, col: number): Slope => ({
	num: 2 * col - 1,
	den: 2 * depth,
})

/** The four quarters around the origin, as a step along and across each. */
const QUADRANTS = [
	(depth: number, col: number) => ({ x: col, y: -depth }),
	(depth: number, col: number) => ({ x: col, y: depth }),
	(depth: number, col: number) => ({ x: depth, y: col }),
	(depth: number, col: number) => ({ x: -depth, y: col }),
]

/**
 * The cells seen from `origin` within a square of `radius` cells each way. A
 * blocking cell is seen; what is behind it isn't. This is symmetric
 * shadowcasting: each quarter is swept outward row by row, and a blocker
 * narrows the wedge the following rows are seen through. It is symmetric (if A
 * sees open cell B, B sees A), and a wall along a corridor is seen whole.
 */
export const visibleCells = (
	origin: Position,
	radius: number,
	/** Undefined outside the map. */
	blocksAt: (pos: Position) => boolean | undefined,
): Set<CellKey> => {
	const seen = new Set<CellKey>([cellKey(origin.x, origin.y)])

	for (const step of QUADRANTS) {
		const scan = (depth: number, start: Slope, end: Slope) => {
			if (depth > radius) return
			// The row's cells inside the wedge; a half rounds into it.
			const first = Math.floor(
				(2 * depth * start.num + start.den) / (2 * start.den),
			)
			const last = Math.ceil((2 * depth * end.num - end.den) / (2 * end.den))
			let from = start
			let wasBlocked: boolean | undefined
			for (let col = first; col <= last; col++) {
				const offset = step(depth, col)
				const pos = { x: origin.x + offset.x, y: origin.y + offset.y }
				const blocks = blocksAt(pos)
				const isBlocked = blocks ?? true
				// An open cell counts only if its centre is inside the wedge; a
				// blocker counts if any of it is.
				const isCentred =
					col * from.den >= depth * from.num && col * end.den <= depth * end.num
				if (blocks !== undefined && (blocks || isCentred)) {
					seen.add(cellKey(pos.x, pos.y))
				}
				if (wasBlocked === true && !isBlocked) from = edgeSlope(depth, col)
				if (wasBlocked === false && isBlocked) {
					scan(depth + 1, from, edgeSlope(depth, col))
				}
				wasBlocked = isBlocked
			}
			if (wasBlocked === false) scan(depth + 1, from, end)
		}
		scan(1, { num: -1, den: 1 }, { num: 1, den: 1 })
	}
	return seen
}

/** The radius of the strongest fixed light in a cell's stack, 0 for none. */
const fixedLightRadius = (stack: Placement[], defs: DefLookup): number =>
	Math.max(
		0,
		...stack.map((p) => {
			const def = lookupPlacementDef(defs, p)
			return def?.kind === 'object' ? (def.light?.radius ?? 0) : 0
		}),
	)

const positionOf = (key: CellKey): Position => {
	const [x, y] = key.split(',').map(Number)
	return { x, y }
}

/** The four cells beside one. */
const SIDES = [
	{ x: 0, y: -1 },
	{ x: 0, y: 1 },
	{ x: -1, y: 0 },
	{ x: 1, y: 0 },
]

/**
 * The cells a fixed light reaches. One on a blocking cell, such as a fireplace
 * set into a wall, also shines from the open cells beside it, so the wall on
 * either side of it doesn't shade the room in front. Its square stays centred
 * on the light.
 */
const litCells = (
	source: Position,
	radius: number,
	blocksAt: (pos: Position) => boolean | undefined,
): Set<CellKey> => {
	const lit = visibleCells(source, radius, blocksAt)
	if (!blocksAt(source)) return lit

	for (const side of SIDES) {
		const front = { x: source.x + side.x, y: source.y + side.y }
		if (blocksAt(front) !== false) continue
		for (const key of visibleCells(front, radius, blocksAt)) {
			const { x, y } = positionOf(key)
			const away = Math.max(Math.abs(x - source.x), Math.abs(y - source.y))
			if (away <= radius) lit.add(key)
		}
	}
	return lit
}

/**
 * What the party sees from where it stands: everything in line of sight, and in
 * a dark zone only what is lit. That is the party's own light, `ownRadius` cells
 * each way (`partyLightRadius`), plus each fixed
 * light that reaches the party: one whose radius covers it with nothing in the
 * way. A light that doesn't reach stays unseen, however far the party can look.
 */
export const partySight = (
	zone: Zone,
	placements: PlacementMap,
	defs: DefLookup,
	origin: Position,
	ownRadius: number = NO_LIGHT_RADIUS,
): Set<CellKey> => {
	const blocksAt = (pos: Position) =>
		zone.terrain[pos.y]?.[pos.x] === undefined
			? undefined
			: blocksViewAt(zone, placements, defs, pos)
	const wholeMap = Math.max(zone.terrain.length, zone.terrain[0]?.length ?? 0)
	const inLine = visibleCells(origin, wholeMap, blocksAt)
	if (!zone.isDark) return inLine

	const seen = visibleCells(origin, ownRadius, blocksAt)
	const here = cellKey(origin.x, origin.y)
	for (const [key, stack] of Object.entries(placements)) {
		const radius = fixedLightRadius(stack ?? [], defs)
		if (radius === 0) continue
		const lit = litCells(positionOf(key as CellKey), radius, blocksAt)
		if (!lit.has(here)) continue
		for (const cell of lit) if (inLine.has(cell)) seen.add(cell)
	}
	return seen
}
