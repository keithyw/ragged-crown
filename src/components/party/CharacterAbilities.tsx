import { useContentStore } from '@/store/useContentStore'
import type { PlayerCharacter } from '@/types'

/** Names only; an `_id` with no def is left out ([NPCs 7]). */
const namesOf = (
	defs: Map<string, { name: string }>,
	ids: string[],
): string[] => ids.flatMap((id) => defs.get(id)?.name ?? [])

export const CharacterAbilities = ({
	character,
}: {
	character: PlayerCharacter
}) => {
	const races = useContentStore((state) => state.races)
	const classes = useContentStore((state) => state.classes)
	const skills = useContentStore((state) => state.skills)
	const traits = useContentStore((state) => state.traits)
	const deities = useContentStore((state) => state.deities)
	const spells = useContentStore((state) => state.spells)

	// A race and a class may give the same trait.
	const traitIds = new Set([
		...(races.get(character.raceId)?.traitIds ?? []),
		...(character.classes ?? []).flatMap(
			(c) => classes.get(c.classId)?.traitIds ?? [],
		),
	])

	const sections: [string, string[]][] = [
		['Skills', namesOf(skills, character.skills?.map((s) => s.skillId) ?? [])],
		['Traits', namesOf(traits, [...traitIds])],
		['Deity', namesOf(deities, [character.deityId ?? ''])],
		['Prayers', namesOf(spells, character.spellIds ?? [])],
	]

	return (
		<>
			{sections.map(([title, names]) => (
				<div key={title} className='space-y-1.5 text-xs'>
					<h3 className='border-b border-slate-800 pt-2 pb-2 text-xs font-bold tracking-widest text-amber-500 uppercase'>
						{title}
					</h3>
					<p className='text-slate-200 capitalize'>
						{names.join(', ') || <span className='text-slate-600'>None</span>}
					</p>
				</div>
			))}
		</>
	)
}
