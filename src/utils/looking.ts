import type { CellKey, MonsterDef, Placement, Zone } from '@shared/types'
import type { Position } from '@/types'
import type { StoredDoc } from '@/services/ContentSource'
import type { DefLookup } from './content'
import { parseZoneGrid } from './mapParser'

/**
 * What the look command says about a cell ([Game 37]): the top thing drawn
 * there, else the terrain. It reads the grid the map draws, so an invisible
 * object is passed over and a barrier shown as a monster reads as one.
 */
export const lookAt = (
	zone: Zone,
	placements: Partial<Record<CellKey, Placement[]>>,
	defs: DefLookup,
	monsters: Map<string, StoredDoc<MonsterDef>>,
	pos: Position,
): string => {
	const cell = parseZoneGrid(defs, zone, placements, monsters)[pos.y]?.[pos.x]
	const def = cell?.top ?? cell?.terrain
	if (!def) return 'You see nothing there.'
	return def.description ? `${def.name}: ${def.description}` : def.name
}
