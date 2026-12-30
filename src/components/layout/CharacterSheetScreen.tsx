import { useCallback, useEffect, useState } from 'react'
import { GiveCurrencyMenu } from '@/components/inventory/GiveCurrencyMenu'
import { InventoryPanel } from '@/components/inventory/InventoryPanel'
import { SkillScreen } from '@/components/party/SkillScreen'
import {
	inputManager,
	getCharacterEngine,
	getGameEngine,
	tradeEngine,
} from '@/engine'
import { useCharacterCreationStore } from '@/store/useCharacterCreationStore'
import { useContentStore } from '@/store/useContentStore'
import { CharacterAbilities } from '@/components/party/CharacterAbilities'
import { useGameStore } from '@/store/useGameStore'
import { CURRENCIES, STATUS_LABEL } from '@/constants'
import {
	attackProfile,
	carryLimit,
	cn,
	defenseRating,
	encumbrance,
	equippedWeapons,
	heldCurrencies,
	initiativeRating,
	qualifiedName,
	classNames,
	levelText,
	xpText,
	nextLevelText,
	raceName,
	skillPointsLeft,
	totalSkillPoints,
	slotOf,
	statusesOf,
	nextUseChoice,
	refillableLights,
	type UseChoices,
} from '@/utils'
import type { Currency, Interaction } from '@shared/types'

// Trading ([Inventory 21]): first the receiver (a party number), then the item.
type TradeState =
	| null
	| { step: 'recipient'; uid?: string } // uid: chosen already, from the preview
	| { step: 'item'; toNumber: number; toName: string }

// Giving currency ([Currency 11]): first the receiver (a party number), then
// the currency and amount in the popup.
type GiveState =
	| null
	| { step: 'recipient' }
	| { step: 'amount'; toNumber: number; toName: string }

// Dropping ([Inventory 22]): pick an item, then confirm.
type DropState = null | { step: 'item' } | { step: 'confirm'; uid: string }

// Using ([Game 33]): pick an item, then whatever its use asks for.
type UseState =
	| null
	| { step: 'item' }
	| { step: 'light'; uid: string; use: Interaction }
	| { step: 'target'; uid: string; use: Interaction; choices: UseChoices }

export const CharacterSheetScreen = () => {
	const setScreen = useGameStore((state) => state.setScreen)
	const inspectedId = useGameStore((state) => state.inspectedCharacterId)
	const context = useGameStore((state) => state.inspectedContext)

	const createdCharacters = useCharacterCreationStore(
		(state) => state.createdCharacters,
	)

	const party = useGameStore((state) => state.party)

	const waiting = useGameStore((state) =>
		state.inn ? state.innRosters[state.inn.uid] : undefined,
	)
	const inn = useGameStore((state) => state.inn)

	// The guild shows the pool of created characters; in the game the sheet
	// shows the live party, which is the saved game's copy. An inn also shows
	// those waiting there, the created characters who never joined and the
	// innkeeper's recruits.
	const character = (
		context === 'WORLD'
			? party
			: context === 'INN'
				? [
						...party,
						...(waiting ?? []),
						...createdCharacters,
						...(inn ? tradeEngine.recruits(inn.uid) : []),
					]
				: createdCharacters
	).find((c) => c.id === inspectedId)
	const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
	const [trade, setTrade] = useState<TradeState>(null)
	const [itemCursor, setItemCursor] = useState(0)
	const [notice, setNotice] = useState('')
	const [toast, setToast] = useState('')

	// Confirms a move after the fact. It reuses the line the engine just wrote
	// to the event log, so the two can't disagree.
	const showToast = () =>
		setToast(useGameStore.getState().logs[0]?.replace(/^> /, '') ?? '')

	useEffect(() => {
		if (!toast) return
		const timer = setTimeout(() => setToast(''), 3000)
		return () => clearTimeout(timer)
	}, [toast])

	const endTrade = () => {
		setTrade(null)
		setNotice('')
	}

	const [give, setGive] = useState<GiveState>(null)

	const finishGive = useCallback(
		(currency: Currency, amount: number) => {
			if (give?.step !== 'amount' || !character) return
			if (
				getGameEngine().giveCurrency(
					character.id,
					give.toNumber,
					currency,
					amount,
				)
			)
				showToast()
			setGive(null)
			setNotice('')
		},
		[give, character],
	)

	const backToRecipient = useCallback(() => setGive({ step: 'recipient' }), [])

	const [drop, setDrop] = useState<DropState>(null)
	// Equip mode ([Inventory 51]): Space toggles entries until Escape.
	const [equipMode, setEquipMode] = useState(false)
	const items = useContentStore((state) => state.items)
	const races = useContentStore((state) => state.races)
	const classes = useContentStore((state) => state.classes)

	// The quest-item check comes before the confirmation.
	// Shared by the D key and the preview's Drop button.
	const startDrop = useCallback(
		(uid: string) => {
			if (!character) return
			const check = getGameEngine().canDrop(character.id, uid)
			if (check === 'quest_item') setNotice("A quest item can't be dropped.")
			else if (check === 'ok') {
				setDrop({ step: 'confirm', uid })
				setNotice('')
			}
		},
		[character],
	)

	// Shared by equip mode and the preview's buttons. Equipping runs the
	// engine's checks and says why when one fails; unequipping has none.
	const doEquip = useCallback(
		(uid: string | undefined) => {
			if (!character || !uid) return
			const problem = getGameEngine().equipItem(character.id, uid)
			if (problem) {
				setNotice(problem)
				return
			}
			showToast()
			setNotice('')
		},
		[character],
	)

	const doUnequip = useCallback(
		(uid: string | undefined) => {
			if (!character || !uid) return
			if (getGameEngine().unequipItem(character.id, uid)) showToast()
			setNotice('')
		},
		[character],
	)

	const toggleEquip = useCallback(
		(uid: string | undefined) => {
			if (!character || !uid) return
			if (slotOf(character, uid)) doUnequip(uid)
			else doEquip(uid)
		},
		[character, doEquip, doUnequip],
	)

	const [using, setUsing] = useState<UseState>(null)
	const [showSkills, setShowSkills] = useState(false)
	const closeSkills = useCallback(() => setShowSkills(false), [])

	// Asks for the next choice a use needs, or runs it once it has them all.
	const continueUse = useCallback(
		(uid: string, use: Interaction, choices: UseChoices) => {
			if (!character) return
			const next = nextUseChoice(use, choices)
			if (next === 'light') {
				const first = refillableLights(character, items)[0]
				setItemCursor(
					(character.inventory ?? []).findIndex((e) => e.uid === first?.uid),
				)
				setUsing({ step: 'light', uid, use })
				setNotice('')
			} else if (next === 'target') {
				setUsing({ step: 'target', uid, use, choices })
				setNotice('')
			} else {
				const used = getGameEngine().finishUse(character.id, uid, use, choices)
				setUsing(null)
				if (used) {
					showToast()
					setNotice('')
				} else {
					setNotice(useGameStore.getState().logs[0]?.replace(/^> /, '') ?? '')
				}
			}
		},
		[character, items],
	)

	// The U key, with an item picked, and the preview's Use button.
	const startUse = useCallback(
		(uid: string) => {
			if (!character) return
			const result = getGameEngine().startUse(character.id, uid)
			if ('refused' in result) {
				setUsing(null)
				setNotice(result.refused)
			} else if (result.use) continueUse(uid, result.use, {})
		},
		[character, continueUse],
	)

	// A click or Enter while a use is choosing from the pack.
	const pickUseItem = useCallback(
		(uid: string | undefined) => {
			if (!character || !uid) return
			if (using?.step === 'item') startUse(uid)
			else if (using?.step === 'light') {
				if (refillableLights(character, items).some((e) => e.uid === uid)) {
					continueUse(using.uid, using.use, { lightUid: uid })
				} else setNotice("That can't be refilled.")
			}
		},
		[character, items, using, startUse, continueUse],
	)

	const pickDropItem = useCallback(
		(uid: string | undefined) => {
			if (drop?.step === 'item' && uid) startDrop(uid)
		},
		[drop, startDrop],
	)

	// The preview's Trade button: the item is chosen, so only the receiver is
	// left to pick.
	const startTrade = useCallback((uid: string) => {
		if (useGameStore.getState().party.length < 2) {
			setNotice('There is no one to trade with.')
		} else {
			setTrade({ step: 'recipient', uid })
			setNotice('')
		}
	}, [])

	const confirmDrop = useCallback(
		(uid: string) => {
			if (
				character &&
				getGameEngine().dropItem(character.id, uid) === 'dropped'
			)
				showToast()
			setDrop(null)
			setNotice('')
		},
		[character],
	)

	const pickTradeItem = useCallback(
		(uid: string | undefined) => {
			if (trade?.step !== 'item' || !character || !uid) return
			const result = getGameEngine().tradeItem(
				character.id,
				uid,
				trade.toNumber,
			)
			if (result === 'too_heavy') setNotice('Too heavy!')
			else if (result === 'equipped') setNotice('Unequip it first.')
			else {
				if (result === 'traded') showToast()
				setTrade(null)
				setNotice('')
			}
		},
		[trade, character],
	)

	const handleBack = useCallback(() => {
		if (context === 'GUILD' || context === 'INN') {
			// this might be wrong because of key bindings
			getGameEngine().enterPartyRosterMode()
		} else {
			if (context === 'WORLD') getGameEngine().enterWorldMode()
			else setScreen('MAIN_MENU') // Fallback return route
		}
	}, [context, setScreen])

	const handleDelete = useCallback(() => {
		if (character) {
			getCharacterEngine().removeCharacter(character)
			handleBack()
		}
	}, [character, handleBack])

	useEffect(() => {
		const unbind = inputManager.registerHandler((key, event) => {
			const k = key.toLowerCase()

			// The skill screen takes every key while it is up.
			if (showSkills) return false

			if (showDeleteConfirm) {
				if (k === 'y') {
					handleDelete()
					return true
				}
				if (k === 'n' || key === 'Escape') {
					setShowDeleteConfirm(false)
					return true
				}
				return false
			}

			if (give) {
				// The popup handles its own keys.
				if (give.step === 'amount') return false
				const sorted = [...useGameStore.getState().party].sort(
					(a, b) => a.order - b.order,
				)
				const to = /^[1-9]$/.test(key) ? sorted[Number(key) - 1] : undefined
				if (key === 'Escape') {
					setGive(null)
					setNotice('')
				} else if (to?.id === character?.id) {
					setNotice('Choose another character.')
				} else if (to) {
					setGive({ step: 'amount', toNumber: Number(key), toName: to.name })
					setNotice('')
				}
				return true
			}

			if (trade) {
				const sorted = [...useGameStore.getState().party].sort(
					(a, b) => a.order - b.order,
				)
				if (key === 'Escape') {
					endTrade()
				} else if (trade.step === 'recipient') {
					const to = /^[1-9]$/.test(key) ? sorted[Number(key) - 1] : undefined
					if (to?.id === character?.id) {
						setNotice('Choose another character.')
					} else if (to && trade.uid && character) {
						// Chosen from the preview: trade straight away.
						const result = getGameEngine().tradeItem(
							character.id,
							trade.uid,
							Number(key),
						)
						if (result === 'too_heavy') setNotice('Too heavy!')
						else if (result === 'equipped') setNotice('Unequip it first.')
						else {
							if (result === 'traded') showToast()
							endTrade()
						}
					} else if (to) {
						setTrade({ step: 'item', toNumber: Number(key), toName: to.name })
						setItemCursor(0)
						setNotice('')
					}
				} else {
					const entries = character?.inventory ?? []
					if (key === 'ArrowLeft' || key === 'ArrowUp') {
						setItemCursor((c) => Math.max(0, c - 1))
					} else if (key === 'ArrowRight' || key === 'ArrowDown') {
						setItemCursor((c) => Math.min(entries.length - 1, c + 1))
					} else if (key === 'Enter') {
						pickTradeItem(entries[itemCursor]?.uid)
					}
				}
				return true
			}

			if (equipMode) {
				const entries = character?.inventory ?? []
				// Otherwise a button left focused by a click would also fire.
				if (key === ' ' || key === 'Enter') event.preventDefault()
				if (key === 'Escape') {
					setEquipMode(false)
					setNotice('')
				} else if (key === 'ArrowLeft' || key === 'ArrowUp') {
					setItemCursor((c) => Math.max(0, c - 1))
				} else if (key === 'ArrowRight' || key === 'ArrowDown') {
					setItemCursor((c) => Math.min(entries.length - 1, c + 1))
				} else if (key === ' ') {
					toggleEquip(entries[itemCursor]?.uid)
				}
				return true
			}

			if (using) {
				const entries = character?.inventory ?? []
				if (key === 'Escape') {
					setUsing(null)
					setNotice('')
				} else if (using.step === 'target') {
					const sorted = [...useGameStore.getState().party].sort(
						(a, b) => a.order - b.order,
					)
					const to = /^[1-9]$/.test(key) ? sorted[Number(key) - 1] : undefined
					if (to) {
						continueUse(using.uid, using.use, {
							...using.choices,
							targetId: to.id,
						})
					}
				} else if (key === 'ArrowLeft' || key === 'ArrowUp') {
					setItemCursor((c) => Math.max(0, c - 1))
				} else if (key === 'ArrowRight' || key === 'ArrowDown') {
					setItemCursor((c) => Math.min(entries.length - 1, c + 1))
				} else if (key === 'Enter') {
					// Otherwise a button left focused by a click would also fire.
					event.preventDefault()
					pickUseItem(entries[itemCursor]?.uid)
				}
				return true
			}

			if (drop) {
				const entries = character?.inventory ?? []
				if (key === 'Escape') {
					setDrop(null)
					setNotice('')
				} else if (drop.step === 'confirm') {
					if (k === 'y' || key === 'Enter') confirmDrop(drop.uid)
					else if (k === 'n') setDrop(null)
				} else if (key === 'ArrowLeft' || key === 'ArrowUp') {
					setItemCursor((c) => Math.max(0, c - 1))
				} else if (key === 'ArrowRight' || key === 'ArrowDown') {
					setItemCursor((c) => Math.min(entries.length - 1, c + 1))
				} else if (key === 'Enter') {
					pickDropItem(entries[itemCursor]?.uid)
				}
				return true
			}

			if (key === 'Escape') {
				handleBack()
				return true
			}

			if (k === 's') {
				setShowSkills(true)
				setNotice('')
				return true
			}

			if (context === 'GUILD' && (key === 'Delete' || k === 'x')) {
				setShowDeleteConfirm(true)
				return true
			}

			if (context === 'WORLD') {
				// X or M leaves for the map (X is delete in the guild, so only here).
				if (k === 'x' || k === 'm') {
					handleBack()
					return true
				}
				if (k === 'd') {
					if ((character?.inventory ?? []).length === 0) {
						setNotice('There is nothing to drop.')
					} else {
						setDrop({ step: 'item' })
						setItemCursor(0)
						setNotice('')
					}
					return true
				}
				if (k === 'u' && character) {
					const result = getGameEngine().startUse(character.id)
					if ('refused' in result) {
						setNotice(result.refused)
					} else if ((character.inventory ?? []).length === 0) {
						setNotice('There is nothing to use.')
					} else {
						setUsing({ step: 'item' })
						setItemCursor(0)
						setNotice('')
					}
					return true
				}
				if (k === 'e') {
					if ((character?.inventory ?? []).length === 0) {
						setNotice('There is nothing carried.')
					} else {
						setEquipMode(true)
						setItemCursor(0)
						setNotice('')
					}
					return true
				}
				if (k === 'g' && character) {
					if (useGameStore.getState().party.length < 2) {
						setNotice('There is no one to give to.')
					} else if (heldCurrencies(character).length === 0) {
						setNotice('There is no currency to give.')
					} else {
						setGive({ step: 'recipient' })
						setNotice('')
					}
					return true
				}
				if (k === 'p' && character) {
					if (getGameEngine().poolCurrency(character.id)) {
						showToast()
						setNotice('')
					} else {
						setNotice('There is nothing to pool.')
					}
					return true
				}
				if (k === 't') {
					if (useGameStore.getState().party.length < 2) {
						setNotice('There is no one to trade with.')
					} else {
						setTrade({ step: 'recipient' })
						setNotice('')
					}
					return true
				}
				// 1-9: the party member in that position. Alternative for larger
				// parties is a separate card ([Game 15]).
				if (/^[1-9]$/.test(key)) {
					const member = [...useGameStore.getState().party].sort(
						(a, b) => a.order - b.order,
					)[Number(key) - 1]
					if (member) {
						useGameStore.getState().setInspectedCharacter(member.id, 'WORLD')
					}
					return true
				}
			}

			return false
		})

		return () => unbind()
	}, [
		handleBack,
		handleDelete,
		character,
		context,
		showDeleteConfirm,
		give,
		trade,
		drop,
		equipMode,
		toggleEquip,
		itemCursor,
		pickTradeItem,
		pickDropItem,
		confirmDrop,
		using,
		continueUse,
		pickUseItem,
		showSkills,
	])

	const dropEntry =
		drop?.step === 'confirm'
			? character?.inventory?.find((e) => e.uid === drop.uid)
			: undefined
	const dropDef = items.get(dropEntry?.itemId ?? '')
	const dropName = dropDef
		? qualifiedName(dropDef.name, dropEntry?.qualifiers)
		: 'This item'

	if (!character) {
		return (
			<div className='flex min-h-screen flex-col items-center justify-center border-4 border-slate-800 bg-slate-950 p-8 font-mono text-slate-100'>
				<p className='text-sm text-slate-400'>Character record not found.</p>
				<button
					type='button'
					onClick={handleBack}
					className='mt-4 rounded border border-amber-500 bg-amber-950/40 px-4 py-2 text-xs font-bold text-amber-300'
				>
					Return
				</button>
			</div>
		)
	}

	// One line per weapon held, each naming its weapon ([Inventory 49]); bare
	// hands when there is none.
	const weapons = equippedWeapons(character, items)
	const attacks = (
		weapons.length
			? weapons.map((w) => ({ name: w.name, slot: w.slot }))
			: [{ name: 'Bare hands', slot: undefined }]
	).map(({ name, slot }) => {
		const profile = attackProfile(character, items, slot)
		return {
			name,
			slot,
			damage:
				profile.min === profile.max
					? `${profile.min}`
					: `${profile.min}-${profile.max}`,
			initiative: initiativeRating(character, items, slot),
		}
	})
	const statuses = statusesOf(character)
	const skillPoints = totalSkillPoints(skillPointsLeft(character, classes))

	// What the Commands panel shows for the current mode.
	const modeLabel =
		give?.step === 'recipient'
			? 'Give currency: choose who receives it'
			: trade?.step === 'recipient'
				? 'Trade: choose who receives it'
				: trade?.step === 'item'
					? `Trade to ${trade.toName}: choose an item`
					: drop?.step === 'item'
						? 'Drop: choose an item'
						: equipMode
							? 'Equip: choose items'
							: using?.step === 'item'
								? 'Use: choose an item'
								: using?.step === 'light'
									? 'Use: choose a light to fill'
									: using?.step === 'target'
										? 'Use: on whom?'
										: ''
	const commands: [string, string][] =
		trade?.step === 'recipient' ||
		give?.step === 'recipient' ||
		using?.step === 'target'
			? [
					[`1-${party.length}`, 'Choose character'],
					['ESC', 'Cancel'],
				]
			: trade?.step === 'item' || drop?.step === 'item' || using
				? [
						['←/→', 'Select'],
						['ENTER', trade ? 'Give' : drop ? 'Drop' : 'Use'],
						['ESC', 'Cancel'],
					]
				: equipMode
					? [
							['←/→', 'Select'],
							['SPACE', 'Equip / Unequip'],
							['ESC', 'Done'],
						]
					: context === 'WORLD'
						? [
								[`1-${party.length}`, 'Character'],
								['T', 'Trade'],
								['D', 'Drop'],
								['U', 'Use'],
								['S', 'Skills'],
								['E', 'Equip'],
								['G', 'Give currency'],
								['P', 'Pool currency'],
								['X / M / ESC', 'Return to Map'],
							]
						: [
								['S', 'Skills'],
								['ESC', 'Return to Roster'],
							]

	return (
		<div className='flex min-h-screen flex-col justify-between border-4 border-slate-800 bg-slate-950 p-8 font-mono text-slate-100'>
			{/* Top Bar / Navigation Header */}
			<div className='flex items-center justify-between border-b border-slate-800 pb-4'>
				<div>
					<h1 className='text-3xl font-extrabold tracking-wider text-amber-500'>
						{character.name}
					</h1>
					<p className='mt-1 text-xs text-slate-500 uppercase'>
						Level {levelText(character)} • {character.gender} •{' '}
						{raceName(races, character.raceId)} {classNames(classes, character)}
					</p>
				</div>
				<button
					type='button'
					onClick={handleBack}
					className='rounded border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-bold text-slate-300 hover:border-slate-500'
				>
					[ ESC ] Back
				</button>
			</div>

			{/* Primary Content Grid */}
			<div className='my-6 grid flex-1 grid-cols-12 gap-6'>
				{/* Left Column: Vitals & Base Stats */}
				<div className='col-span-4 space-y-4 rounded border border-slate-800 bg-slate-900/40 p-5'>
					<h3 className='border-b border-slate-800 pb-2 text-xs font-bold tracking-widest text-amber-500 uppercase'>
						Vitals & Attributes
					</h3>

					<div className='space-y-2 text-xs'>
						<div className='flex justify-between border-b border-slate-800/60 pb-1'>
							<span className='text-slate-500'>HEALTH:</span>
							<span className='font-bold text-emerald-400'>
								{character.hp.current} / {character.hp.max}
							</span>
						</div>
						<div className='flex justify-between border-b border-slate-800/60 pb-1'>
							<span className='text-slate-500'>STATUS:</span>
							<span
								className={cn(
									'font-bold',
									statuses.length ? 'text-red-400' : 'text-emerald-400',
								)}
							>
								{statuses.length
									? statuses.map((s) => STATUS_LABEL[s]).join(', ')
									: 'Healthy'}
							</span>
						</div>
						<div className='flex justify-between border-b border-slate-800/60 pb-1'>
							<span className='text-slate-500'>AGE:</span>
							<span className='font-bold text-slate-200'>
								{character.age ?? 'Unknown'}
							</span>
						</div>
						<div className='flex justify-between border-b border-slate-800/60 pb-1'>
							<span className='text-slate-500'>SPELL POINTS:</span>
							<span className='font-bold text-sky-400'>
								{character.sp.current} / {character.sp.max}
							</span>
						</div>
						<div className='flex justify-between border-b border-slate-800/60 pb-1'>
							<span className='text-slate-500'>DAMAGE:</span>
							<span className='flex flex-col items-end font-bold text-slate-200'>
								{attacks.map((a) => (
									<span key={a.slot ?? 'single'}>
										{a.name && (
											<span className='font-normal text-slate-500'>
												{a.name}:{' '}
											</span>
										)}
										{a.damage}
									</span>
								))}
							</span>
						</div>
						<div className='flex justify-between border-b border-slate-800/60 pb-1'>
							<span className='text-slate-500'>DEFENSE:</span>
							<span className='font-bold text-slate-200'>
								{defenseRating(character, items)}
							</span>
						</div>
						<div className='flex justify-between border-b border-slate-800/60 pb-1'>
							<span className='text-slate-500'>INITIATIVE:</span>
							<span className='flex flex-col items-end font-bold text-slate-200'>
								{attacks.map((a) => (
									<span key={a.slot ?? 'single'}>
										{a.name && (
											<span className='font-normal text-slate-500'>
												{a.name}:{' '}
											</span>
										)}
										{a.initiative}
									</span>
								))}
							</span>
						</div>
						<div className='flex justify-between border-b border-slate-800/60 pb-1'>
							<span className='text-slate-500'>XP:</span>
							<span className='font-bold text-slate-200'>
								{xpText(character)}
							</span>
						</div>
						<div className='flex justify-between border-b border-slate-800/60 pb-1'>
							<span className='text-slate-500'>NEXT LEVEL:</span>
							<span className='font-bold text-slate-200'>
								{nextLevelText(classes, character)}
							</span>
						</div>
						<button
							type='button'
							onClick={() => setShowSkills(true)}
							className={cn(
								'w-full space-y-1 rounded border p-2 text-left',
								skillPoints > 0
									? 'animate-pulse border-amber-400 bg-amber-950/40 shadow-[0_0_12px] shadow-amber-500/60'
									: 'border-slate-800 bg-slate-950/60 hover:border-slate-600',
							)}
						>
							<span className='flex justify-between'>
								<span className='text-slate-400'>SKILL POINTS:</span>
								<span className='font-bold text-amber-400'>{skillPoints}</span>
							</span>
							<span className='block text-slate-300'>
								<span className='mr-1.5 font-bold text-amber-400'>[S]</span>
								Skills
							</span>
						</button>
					</div>

					<div className='space-y-1.5 pt-2 text-xs'>
						{Object.entries(character.attributes).map(([stat, val]) => (
							<div
								key={stat}
								className='flex justify-between rounded border border-slate-800 bg-slate-950/60 p-2'
							>
								<span className='text-slate-400 uppercase'>{stat}:</span>
								<span className='font-bold text-amber-400'>{val}</span>
							</div>
						))}
					</div>

					<CharacterAbilities character={character} />

					<h3 className='border-b border-slate-800 pt-2 pb-2 text-xs font-bold tracking-widest text-amber-500 uppercase'>
						Currency
					</h3>
					<div className='grid grid-cols-2 gap-1.5 text-xs'>
						{CURRENCIES.map((c) => (
							<div
								key={c}
								className='flex justify-between rounded border border-slate-800 bg-slate-950/60 p-2'
							>
								<span className='text-slate-400 uppercase'>{c}:</span>
								<span className='font-bold text-amber-400'>
									{character.currency?.[c] ?? 0}
								</span>
							</div>
						))}
					</div>
				</div>

				{/* Right Column: Inventory (equipment & spells come later) */}
				<div className='col-span-8 flex flex-col gap-1'>
					<InventoryPanel
						entries={character.inventory ?? []}
						weight={{
							carried: encumbrance(character, items),
							limit: carryLimit(character),
						}}
						onTrade={context === 'WORLD' ? (e) => startTrade(e.uid) : undefined}
						onDrop={context === 'WORLD' ? (e) => startDrop(e.uid) : undefined}
						onUse={context === 'WORLD' ? (e) => startUse(e.uid) : undefined}
						equipment={character.equipment}
						onEquip={context === 'WORLD' ? (e) => doEquip(e.uid) : undefined}
						onUnequip={
							context === 'WORLD' ? (e) => doUnequip(e.uid) : undefined
						}
						selecting={
							trade?.step === 'item'
								? {
										cursor: itemCursor,
										onPick: (entry) => pickTradeItem(entry.uid),
									}
								: drop?.step === 'item'
									? {
											cursor: itemCursor,
											onPick: (entry) => pickDropItem(entry.uid),
										}
									: equipMode
										? {
												cursor: itemCursor,
												onPick: (entry) => toggleEquip(entry.uid),
											}
										: using?.step === 'item' || using?.step === 'light'
											? {
													cursor: itemCursor,
													onPick: (entry) => pickUseItem(entry.uid),
												}
											: undefined
						}
					/>
					{/* Messages: reserved height so the layout doesn't jump */}
					<div className='h-5 text-center text-sm leading-5 font-bold'>
						{notice ? (
							<span className='text-rose-400'>{notice}</span>
						) : (
							toast && <span className='text-emerald-400'>{toast}</span>
						)}
					</div>

					{/* Commands: what the keys do right now */}
					<div className='rounded border border-slate-800 bg-slate-900/40 p-4'>
						<h3 className='border-b border-slate-800 pb-2 text-xs font-bold tracking-widest text-amber-500 uppercase'>
							Commands
							{modeLabel && (
								<span className='ml-3 text-sky-400 normal-case'>
									{modeLabel}
								</span>
							)}
						</h3>
						<div className='flex flex-wrap items-center gap-x-6 gap-y-2 pt-3 text-sm'>
							{commands.map(([key, label]) => (
								<span key={key} className='text-slate-300'>
									<span className='mr-1.5 font-bold text-amber-400'>
										[{key}]
									</span>
									{label}
								</span>
							))}
							{context === 'GUILD' && (
								<button
									type='button'
									onClick={() => setShowDeleteConfirm(true)}
									className='ml-auto rounded border border-rose-900 bg-rose-950/40 px-4 py-2 text-xs font-bold text-rose-400 hover:bg-rose-900 hover:text-slate-100'
								>
									[ DEL / X ] Delete Character
								</button>
							)}
						</div>
					</div>
				</div>
			</div>

			{showSkills && (
				<SkillScreen
					character={character}
					canSpend={context === 'WORLD'}
					onClose={closeSkills}
				/>
			)}

			{give?.step === 'amount' && (
				<GiveCurrencyMenu
					from={character}
					toName={give.toName}
					onGive={finishGive}
					onBack={backToRecipient}
				/>
			)}

			{drop?.step === 'confirm' && (
				<div className='fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-6 font-mono'>
					<div className='w-full max-w-md space-y-4 rounded border border-amber-500 bg-slate-900 p-6 text-center shadow-2xl'>
						<h4 className='text-sm font-bold tracking-wider text-amber-500 uppercase'>
							Drop this item?
						</h4>
						<p className='text-xs text-slate-300'>
							{dropName} will be removed from the game.
						</p>
						<p className='text-xs text-slate-500'>
							[ Y / ENTER ] Drop • [ N / ESC ] Cancel
						</p>
					</div>
				</div>
			)}

			{/* Confirmation Dialog Overlay */}
			{showDeleteConfirm && (
				<div className='fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-6 font-mono'>
					<div className='w-full max-w-md space-y-4 rounded border border-rose-500 bg-slate-900 p-6 text-center shadow-2xl'>
						<h4 className='text-sm font-bold tracking-wider text-rose-500 uppercase'>
							PERMANENTLY DELETE CHARACTER?
						</h4>
						<p className='text-xs text-slate-300'>
							Are you sure you want to delete{' '}
							<span className='font-bold text-amber-400'>{character.name}</span>
							? This cannot be undone.
						</p>
						<div className='flex justify-center space-x-4 pt-2'>
							<button
								type='button'
								onClick={handleDelete}
								className='rounded border border-rose-500 bg-rose-950 px-4 py-2 text-xs font-bold text-rose-300 hover:bg-rose-600 hover:text-slate-950'
							>
								[ Y ] Yes, Delete
							</button>
							<button
								type='button'
								onClick={() => setShowDeleteConfirm(false)}
								className='rounded border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-bold text-slate-300 hover:border-slate-500'
							>
								[ N / ESC ] Cancel
							</button>
						</div>
					</div>
				</div>
			)}
		</div>
	)
}
