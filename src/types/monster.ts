import type { ResourceBar, Status } from '@/types'
export interface ActiveMonster {
	id: string // Unique instance ID (e.g. "goblin-1", "goblin-2")
	templateId: string // The monster def's _id (useContentStore.monsters)
	name: string
	hp: ResourceBar // Individual current & max HP
	statuses: Status[]
	// Future expansion: equipment, status effects, custom stats, loot
}

export interface MonsterGroup {
	id: string
	name: string
	count: number
	/** Feet from the party, in tens; 10 is melee ([Combat 36]). */
	distance: number
	monsters: ActiveMonster[]
}

export interface ActiveEncounter {
	id: string
	zoneId: string
	difficultyLevel: number
	groups: MonsterGroup[]
	phase: 'INIT' | 'PLANNING' | 'EXECUTION' | 'FLED'
}
