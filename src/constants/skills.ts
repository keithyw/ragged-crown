import type { SkillCategory } from '@shared/types'
import type { Attributes } from '@/types'

/** The skill screen's tabs, and the attribute that adds points to each (tools DATA-MODEL.md 21.3). */
export const SKILL_CATEGORIES: {
	category: SkillCategory
	label: string
	attribute: keyof Attributes
}[] = [
	{ category: 'weapons', label: 'Weapons', attribute: 'strength' },
	{ category: 'academic', label: 'Academic', attribute: 'intelligence' },
	{ category: 'spiritual', label: 'Spiritual', attribute: 'wisdom' },
	{
		category: 'sleightOfHand',
		label: 'Sleight of hand',
		attribute: 'dexterity',
	},
]

/** A skill check rolls one of these per skill level (tools DATA-MODEL.md 17.1). */
export const SKILL_CHECK_DIE = 8
