import { useMemo } from 'react'
import { MapSquare } from '@/components/map/MapSquare'
import { PanelHeader } from '@/components/ui/PanelHeader'
import { SPRITE_SIZE } from '@/constants'
import { useContentStore } from '@/store/useContentStore'
import { useGameStore } from '@/store/useGameStore'
import {
	cellKey,
	hazeCells,
	isSamePosition,
	parseZoneGrid,
	partyLightRadius,
	partySight,
} from '@/utils'

const CELL_GAP_PX = 4 // gap-1 between cells
// Sprites are always drawn at this size, whatever the window or the zone.
const MAP_SCALE = 2

// The map is always drawn in a square of this many cells, however small the
// zone is, so the panel keeps one size. A smaller zone is centred with padding.
const MIN_SLOTS = 16

interface OverheadMapProps {
	title?: string
}

export const OverheadMap = ({ title = 'Overhead View' }: OverheadMapProps) => {
	const currentZone = useGameStore((state) => state.currentZone)
	const playerPosition = useGameStore((state) => state.playerPosition)
	const isMapLoading = useGameStore((state) => state.isMapLoading)
	const runtimePlacements = useGameStore((state) => state.runtimePlacements)
	const tiles = useContentStore((state) => state.tiles)
	const items = useContentStore((state) => state.items)
	const entities = useContentStore((state) => state.entities)
	const monsters = useContentStore((state) => state.monsters)

	const grid = useMemo(() => {
		return currentZone
			? parseZoneGrid(
					{ tiles, items, entities },
					currentZone,
					runtimePlacements,
					monsters,
				)
			: []
	}, [currentZone, runtimePlacements, tiles, items, entities, monsters])

	// A number, so the map only redraws its light when the radius changes.
	const lightRadius = useGameStore((state) =>
		partyLightRadius(state.party, items, state.partyLight),
	)

	const visible = useMemo(() => {
		return currentZone
			? partySight(
					currentZone,
					runtimePlacements,
					{ tiles, items, entities },
					playerPosition,
					lightRadius,
				)
			: new Set<string>()
	}, [
		currentZone,
		runtimePlacements,
		tiles,
		items,
		entities,
		playerPosition,
		lightRadius,
	])

	const haze = useMemo(() => {
		return currentZone
			? hazeCells(
					currentZone,
					runtimePlacements,
					{ tiles, items, entities },
					playerPosition,
					visible,
				)
			: undefined
	}, [
		currentZone,
		runtimePlacements,
		tiles,
		items,
		entities,
		playerPosition,
		visible,
	])

	const { width, height } = currentZone?.dimensions || { width: 0, height: 0 }
	const slots = Math.max(MIN_SLOTS, width, height)
	const cellPx = SPRITE_SIZE * MAP_SCALE
	const squarePx = slots * cellPx + (slots - 1) * CELL_GAP_PX

	if (isMapLoading || !currentZone)
		return (
			<div className='flex h-full w-full items-center justify-center text-xs text-slate-500'>
				Loading...
			</div>
		)

	console.log(playerPosition)

	return (
		<div className='flex h-full w-full flex-col'>
			<PanelHeader title={title} />
			<div className='w-fit overflow-hidden rounded border border-slate-800/80 bg-slate-950 p-2'>
				<div
					className='flex items-center justify-center'
					style={{ width: squarePx, height: squarePx }}
				>
					<div
						className='grid gap-1'
						style={{
							gridTemplateColumns: `repeat(${width}, ${cellPx}px)`,
							gridTemplateRows: `repeat(${height}, ${cellPx}px)`,
						}}
					>
						{grid.flatMap((row) =>
							row.map((cell) => {
								const isPlayer = isSamePosition(cell.position, playerPosition)
								return (
									<MapSquare
										key={`${cell.position.x}-${cell.position.y}`}
										terrain={cell.terrain}
										top={cell.top}
										isPlayer={isPlayer}
										isHidden={
											!visible.has(cellKey(cell.position.x, cell.position.y))
										}
										haze={haze?.get(cellKey(cell.position.x, cell.position.y))}
									/>
								)
							}),
						)}
					</div>
				</div>
			</div>
		</div>
	)
}
