import { TEXT } from '@/constants'
import { combatEngine } from '@/engine'
import { useContentStore } from '@/store/useContentStore'
import { useGameStore } from '@/store/useGameStore'
import type { CombatPhase, PlayerCharacter } from '@/types'
import {
	canCast,
	canPartyAdvance,
	classNames,
	cn,
	commandsByHand,
	equippedWeapon,
	maxCastLevel,
	throwableWeapon,
} from '@/utils'

interface EncounterActionsSectionProps {
	activeCharacter: number | 0
	combatPhase: CombatPhase | null
	party: PlayerCharacter[] | null
	handleAction: (actionType: string) => void
	handleFight: () => void
	handleReset: () => void
	handleRun: () => void
}

export const EncounterActionsSection = ({
	activeCharacter,
	combatPhase,
	party,
	handleAction,
	handleFight,
	handleReset,
	handleRun,
}: EncounterActionsSectionProps) => {
	const currentCharacter = party ? party[activeCharacter] : null
	const classes = useContentStore((state) => state.classes)
	const items = useContentStore((state) => state.items)
	const pendingHand = useGameStore((state) => state.pendingHand) ?? undefined
	// The weapon this command is for, when each hand gets its own.
	const handWeapon =
		currentCharacter && commandsByHand(currentCharacter, items)
			? equippedWeapon(currentCharacter, items, pendingHand)
			: undefined
	const encounter = useGameStore((state) => state.encounter)
	const subPhase = useGameStore((state) => state.subPhase)
	const hasActions = useGameStore((state) => state.actionQueue.length > 0)
	const pendingCast = useGameStore((state) => state.pendingCast)
	const spells = useContentStore((state) => state.spells)

	// The numbered choices of the step a cast is at.
	let spellPrompt = ''
	let spellChoices: string[] = []
	if (subPhase === 'SPELL_SELECT' && pendingCast && currentCharacter) {
		const spell = spells.get(pendingCast.spellId ?? '')
		if (!spell) {
			spellPrompt = 'Select Spell to Cast'
			spellChoices = combatEngine
				.castableSpells(currentCharacter)
				.map((s) => `${s.name} (${s.spCost} SP)`)
		} else if (pendingCast.level === undefined) {
			spellPrompt = `Level of ${spell.name}`
			const max = maxCastLevel(classes, currentCharacter, spell)
			spellChoices = Array.from(
				{ length: max },
				(_, i) => `${(i + 1) * spell.spCost} SP`,
			)
		} else {
			spellPrompt = `Cast ${spell.name} on`
			spellChoices = (party ?? []).map(
				(p) => `${p.name} ${p.hp.current}/${p.hp.max}`,
			)
		}
	}

	return (
		<div className='flex items-center justify-between rounded border border-slate-800 bg-slate-900 p-2'>
			<span className={cn(TEXT.label, 'text-slate-300')}>Party Command:</span>
			{combatPhase == 'INIT' && (
				<div className='flex gap-2'>
					<button
						onClick={handleFight}
						className='rounded bg-amber-600 px-3 py-1 font-mono text-xs font-bold text-slate-950 transition-colors hover:bg-amber-500'
					>
						[F] Fight
					</button>
					<button
						onClick={handleRun}
						className='rounded border border-slate-700 bg-slate-800 px-3 py-1 font-mono text-xs font-bold text-slate-200 transition-colors hover:bg-slate-700'
					>
						[R] Run (100%)
					</button>
				</div>
			)}

			{combatPhase === 'PLANNING' && currentCharacter && (
				<>
					{subPhase === 'ACTION_SELECT' && (
						<div className='space-y-2'>
							<div className='flex items-center justify-between text-xs'>
								<span className='font-bold text-amber-400'>
									Command for #{currentCharacter.order} {currentCharacter.name}{' '}
									({classNames(classes, currentCharacter)})
									{handWeapon && ` - ${handWeapon.name}`}:
								</span>
								<span className='ml-2 text-[10px] text-slate-500'>
									Member {activeCharacter + 1} of {party?.length}
								</span>
							</div>
							<div className='flex gap-2 text-xs'>
								<button
									onClick={() => handleAction('a')}
									className='rounded bg-amber-600 px-3 py-1 font-bold text-slate-950 hover:bg-amber-500'
								>
									[A] Attack
								</button>
								{throwableWeapon(currentCharacter, items, pendingHand) && (
									<button
										onClick={() => handleAction('t')}
										className='rounded bg-amber-600 px-3 py-1 font-bold text-slate-950 hover:bg-amber-500'
									>
										[T] Throw
									</button>
								)}
								{!pendingHand && (
									<>
										<button
											onClick={() => handleAction('d')}
											className='rounded border border-slate-700 bg-slate-800 px-3 py-1 text-slate-200 hover:bg-slate-700'
										>
											[D] Defend
										</button>
										{!hasActions && canPartyAdvance(encounter) && (
											<button
												onClick={() => handleAction('v')}
												className='rounded border border-slate-700 bg-slate-800 px-3 py-1 text-slate-200 hover:bg-slate-700'
											>
												[V] Party Advances
											</button>
										)}
										{canCast(classes, currentCharacter) && (
											<button
												onClick={() => handleAction('c')}
												className='rounded bg-cyan-700 px-3 py-1 font-bold text-slate-100 hover:bg-cyan-600'
											>
												[C] Cast Spell
											</button>
										)}
									</>
								)}
							</div>
						</div>
					)}
					{subPhase === 'TARGET_SELECT' && (
						<div className='ml-4 flex w-full items-center justify-between'>
							<span className='animate-pulse font-bold text-amber-400'>
								&gt; Select Target Group [1-{encounter?.groups.length}]:
							</span>
							<div className='flex gap-2 font-mono text-[10px] text-slate-400'>
								<span className='rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-amber-300'>
									[↑/↓] Select Group
								</span>
								<span className='rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-emerald-300'>
									[Enter] Confirm
								</span>
								<span className='rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-rose-400'>
									[Esc] Cancel
								</span>
							</div>
						</div>
					)}
					{subPhase === 'SPELL_SELECT' && (
						<div className='ml-4 flex w-full flex-wrap items-center justify-between gap-2 text-xs'>
							<span className='font-bold text-cyan-400'>
								&gt; {spellPrompt}:
							</span>
							<div className='flex flex-wrap gap-2'>
								{spellChoices.map((label, i) => (
									<button
										key={i}
										onClick={() =>
											combatEngine.handleSpellSelectInput(String(i + 1))
										}
										className='rounded bg-cyan-700 px-3 py-1 font-bold text-slate-100 hover:bg-cyan-600'
									>
										[{i + 1}] {label}
									</button>
								))}
							</div>
							<span className='rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] text-slate-400'>
								[Esc] Cancel
							</span>
						</div>
					)}
				</>
			)}

			{combatPhase === 'CONFIRMATION' && (
				<div className='flex items-center justify-between text-xs'>
					<span className='font-bold text-emerald-400'>
						&gt;{' '}
						{hasActions
							? 'All actions queued. Confirm round?'
							: 'Nobody is awake. Run the round?'}
					</span>
					<div className='flex gap-2'>
						<span className='rounded bg-emerald-600 px-3 py-1 font-bold text-slate-950'>
							[Enter] Execute
						</span>
						<button
							onClick={handleReset}
							className='rounded border border-slate-700 bg-slate-800 px-3 py-1 text-slate-300'
						>
							[Backspace] Reset
						</button>
					</div>
				</div>
			)}
		</div>
	)
}
