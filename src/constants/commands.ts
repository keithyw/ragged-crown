export interface CommandHelp {
	keys: string
	label: string
}

/** The keys that work while exploring, for the command list on the map screen. */
export const WORLD_COMMANDS: CommandHelp[] = [
	{ keys: '↑ ↓ ← →', label: 'Move' },
	{ keys: 'E', label: 'Enter (stand on a door, stairs or other portal)' },
	{ keys: 'Bump', label: 'Walk into a person or object to interact' },
	{ keys: 'O', label: 'Open (a chest or other object, then a direction)' },
	{ keys: 'G', label: 'Get (pick up an item, then a direction)' },
	{ keys: 'Shift + G', label: 'Get all (the items on top, then a direction)' },
	{ keys: 'T', label: 'Talk (to a person or object, then a direction)' },
	{ keys: 'L', label: 'Look (then a direction)' },
	{ keys: 'S', label: 'Search (then a direction, and who searches)' },
	{ keys: 'U', label: 'Use (then a direction, and who uses it)' },
	{ keys: 'M', label: 'Move (pick a thing, then push it one space)' },
	{ keys: 'C', label: 'Cast (who casts, the spell, its level, then on whom)' },
	{ keys: 'R', label: 'Rest (8 hours; eats food away from a bed)' },
	{ keys: 'I', label: 'Character sheet (inventory)' },
	{ keys: 'Q', label: 'Save the game' },
	{ keys: 'X', label: 'Game Options (save, quit or load)' },
]
