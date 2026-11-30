import type { CellKey, Zone } from '@shared/types'
import type { Position } from '@/types'
import { cellKey, type DefLookup } from './content'
import type { PlacementMap } from './placements'
import { blocksViewAt, visibleCells } from './sight'
import { SPRITE_SIZE } from '@/constants/sprite'

// The soft edge of the darkness: a hint of the cells just past the light.

/** The way from a hinted cell to a lit one beside it, corners included. */
export interface LitSide {
	x: -1 | 0 | 1
	y: -1 | 0 | 1
}

const AROUND: LitSide[] = [
	{ x: -1, y: -1 },
	{ x: 0, y: -1 },
	{ x: 1, y: -1 },
	{ x: -1, y: 0 },
	{ x: 1, y: 0 },
	{ x: -1, y: 1 },
	{ x: 0, y: 1 },
	{ x: 1, y: 1 },
]

/**
 * The cells of a dark zone to hint at: unlit, beside a lit one, and in the
 * party's line of sight, so nothing behind a wall shows. Each comes with the
 * directions its lit neighbours lie in.
 */
export const hazeCells = (
	zone: Zone,
	placements: PlacementMap,
	defs: DefLookup,
	origin: Position,
	lit: Set<string>,
): Map<CellKey, LitSide[]> => {
	const edges = new Map<CellKey, LitSide[]>()
	if (!zone.isDark) return edges

	const wholeMap = Math.max(zone.terrain.length, zone.terrain[0]?.length ?? 0)
	const inLine = visibleCells(origin, wholeMap, (pos) =>
		zone.terrain[pos.y]?.[pos.x] === undefined
			? undefined
			: blocksViewAt(zone, placements, defs, pos),
	)
	zone.terrain.forEach((row, y) =>
		row.forEach((_, x) => {
			const key = cellKey(x, y)
			if (lit.has(key) || !inLine.has(key)) return
			const sides = AROUND.filter((s) => lit.has(cellKey(x + s.x, y + s.y)))
			if (sides.length > 0) edges.set(key, sides)
		}),
	)
	return edges
}

/**
 * Whether a pixel of a hinted cell is blacked out: all of the part away from the
 * light, and every other pixel of the half (or corner) toward it.
 */
export const isHazed = (px: number, py: number, sides: LitSide[]): boolean => {
	const half = SPRITE_SIZE / 2
	// Whether a pixel is in the half of the cell on that side; 0 is either half.
	const toward = (p: number, side: number) =>
		side === 0 || (side < 0 ? p < half : p >= half)
	const isNear = sides.some((s) => toward(px, s.x) && toward(py, s.y))
	return !isNear || (px + py) % 2 === 0
}
