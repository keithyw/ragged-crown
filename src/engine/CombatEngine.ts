import {
	BASE_INITIATIVE,
	CURRENCIES,
	DEFAULT_STARTING_POSITION,
	DEFEND_DEFENSE_BONUS,
	STARTER_DEFENSE_BONUS,
} from '@/constants'
import { inputManager } from '@/engine'
import { useContentStore } from '@/store/useContentStore'
import { useGameStore } from '@/store/useGameStore'
import { zoneLoaderService } from '@/services/ZoneLoaderService'
import {
	type ActiveEncounter,
	type ActiveMonster,
	type CharacterCurrency,
	type CombatActionType,
	type MonsterGroup,
	type PlayerCharacter,
	type PoolItem,
	type QueuedAction,
	type ThrownWeapon,
} from '@/types'
import {
	attackProfile,
	currencyShare,
	encounterCurrency,
	encounterXp,
	initiativeRating,
	mitigate,
	xpShare,
	monsterAttack,
	MELEE_DISTANCE,
	canPartyAdvance,
	closerBy10,
	inMelee,
	rollAdvances,
	shotProblem,
	commandsByHand,
	throwableWeapon,
	throwProblem,
} from '@/utils/combat'
import { addXp, canCast } from '@/utils/character'
import {
	canBeCast,
	castSpell,
	isPartySpell,
	maxCastLevel,
} from '@/utils/casting'
import {
	defenseRating,
	equippedWeapon,
	equippedWeapons,
	type HandSlot,
} from '@/utils/equipment'
import { addCurrency, currencyText } from '@/utils/currency'
import { buildPool, recoverThrown, throwOne } from '@/utils/inventory'
import { rollLootTable } from '@/utils/loot'
import { rollToWake, takeHit, wakeAll } from '@/utils/awaken'
import {
	characterAttackRoll,
	monsterAttackRoll,
	rollToHit,
} from '@/utils/toHit'
import { hasStatus, isDown, withStatus } from '@/utils/status'
import {
	encounterCandidates,
	pickWeighted,
	rollNumberAppearing,
} from '@/utils/encounters'
import { qualifiedName } from '@/utils/qualifiers'
import type { EncounterGroup, MonsterDef, TileDef, Zone } from '@shared/types'
import type { StoredDoc } from '@/services/ContentSource'

export class CombatEngine {
	private unbindInput?: () => void
	private onExitCombat?: (outcome: 'won' | 'fled') => void

	private pendingActionType: CombatActionType | null = null
	// A dual wielder's attacks ([Combat 27]): the hands still to be given a
	// target, and the attacks already given one. Queued together once both
	// have a target, so Escape cancels both.
	private pendingSlots: HandSlot[] = []
	private pendingAttacks: QueuedAction[] = []
	// The monster that downed the last party member to fall ([Combat 26]).
	private lastKiller: string | null = null
	/** What the beaten monsters' loot tables rolled, handed out after the fight. */
	private loot: PoolItem[] = []
	/** What has been thrown this fight, returned on a win ([Combat 39]). */
	private thrown: ThrownWeapon[] = []

	public enterCombat(onExitCombat?: (outcome: 'won' | 'fled') => void): void {
		if (onExitCombat) {
			this.onExitCombat = onExitCombat
		}
		const store = useGameStore.getState()
		store.setCombatPhase('INIT')
		this.lastKiller = null
		this.thrown = []
		this.clearPending()
		store.setActiveCharacter(0)
		store.clearActionQueue()

		this.bindInitInputs()
	}

	public startPlanning(): void {
		const store = useGameStore.getState()
		store.setCombatPhase('PLANNING')
		store.setSubPhase('ACTION_SELECT')
		store.setSelectedTargetIndex(-1)
		// A downed character gets no turn: start at the first one still up.
		const first = store.party.findIndex(
			(p, i) => i >= store.activeCharacter && !isDown(p),
		)
		if (first < 0) {
			// Everyone left is asleep: there is nothing to plan, but the round
			// still runs ([Status 3]).
			store.setCombatPhase('CONFIRMATION')
			this.bindConfirmationInputs()
			return
		}
		store.setActiveCharacter(first)
		this.bindPlanningInputs()
	}

	private bindInitInputs(): void {
		this.unbindInput?.()
		this.unbindInput = inputManager.registerHandler((key) => {
			const k = key.toLowerCase()
			if (k === 'f') {
				this.startPlanning()
				return true
			}
			if (k === 'r') {
				this.flee()
				return true
			}
			return false
		})
	}

	private bindPlanningInputs(): void {
		const store = useGameStore.getState()
		this.unbindInput?.()
		this.unbindInput = inputManager.registerHandler((key) => {
			if (key === 'Backspace') {
				this.resetPlanning()
				return true
			}

			if (store.subPhase === 'ACTION_SELECT') {
				return this.handleActionSelectInput(key.toLowerCase())
			}

			if (store.subPhase === 'TARGET_SELECT') {
				return this.handleTargetSelectInput(key)
			}

			return false
		})
	}

	public bindTargetSelectInput(monsterGroup: number[]): void {
		let pos = 0
		const store = useGameStore.getState()
		store.setSelectedTargetIndex(monsterGroup[pos])
		this.unbindInput?.()

		this.unbindInput = inputManager.registerHandler((key) => {
			if (key === 'ArrowUp') {
				pos = (pos - 1 + monsterGroup.length) % monsterGroup.length
				store.setSelectedTargetIndex(monsterGroup[pos])
				return true
			}
			if (key === 'ArrowDown') {
				pos = (pos + 1) % monsterGroup.length
				store.setSelectedTargetIndex(monsterGroup[pos])
				return true
			}
			if (key === 'Enter') {
				if (this.pendingActionType) {
					this.commitAction(this.pendingActionType, monsterGroup[pos])
				}
				return true
			}
			if (key === 'Escape') {
				this.cancelTargetSelection()
				return true
			}
			return false
		})
	}

	public handleActionSelectInput(key: string): boolean {
		const store = useGameStore.getState()
		const party = store.party
		const activeIndex = store.activeCharacter
		const currentChar = party[activeIndex]
		if (!currentChar) return false

		const hand = store.pendingHand ?? undefined
		if (key === 'a' || key === 't') {
			const actionType = key === 'a' ? 'ATTACK' : 'THROW'
			const { items } = useContentStore.getState()
			if (key === 't' && !throwableWeapon(currentChar, items, hand)) {
				return false
			}
			// The first hand's command starts the set; the second hand's joins it.
			if (!hand) {
				const weapons = equippedWeapons(currentChar, items)
				this.pendingSlots =
					weapons.length === 2 ? weapons.map((w) => w.slot) : []
				this.pendingAttacks = []
			}
			this.queueOrPromptTarget(actionType)
			return true
		}
		// Only an attack or a throw for a second hand; Escape starts over.
		if (hand) {
			if (key !== 'escape') return false
			this.cancelTargetSelection()
			return true
		}
		// The whole party's round, so only before anyone has a command.
		if (
			key === 'v' &&
			store.actionQueue.length === 0 &&
			canPartyAdvance(store.encounter)
		) {
			this.queuePartyAdvance()
			return true
		}
		if (key === 'd') {
			this.commitAction('DEFEND')
			return true
		}
		if (key === 'c') {
			if (canCast(useContentStore.getState().classes, currentChar)) {
				this.promptSpell(currentChar)
				return true
			}
		}
		return false
	}

	/**
	 * The party advances ([Combat 36]): one action for everyone, on the
	 * initiative of the fastest character still up.
	 */
	private queuePartyAdvance(): void {
		const store = useGameStore.getState()
		const [fastest] = store.party
			.filter((p) => !isDown(p))
			.sort((a, b) => b.attributes.speed - a.attributes.speed)
		if (!fastest) return
		store.queueAction({ actorId: fastest.id, actionType: 'ADVANCE' })
		store.addLog('> The party will advance.')
		store.setCombatPhase('CONFIRMATION')
		this.bindConfirmationInputs()
	}

	private queueOrPromptTarget(actionType: CombatActionType): void {
		const store = useGameStore.getState()
		const encounter = store.encounter
		if (!encounter) return

		// Single target group automatically commits target index 0
		if (encounter.groups.length <= 1) {
			this.commitAction(actionType, 0)
		} else {
			const monsterGroups = encounter.groups
				.map((g, idx) => (g.monsters.some((m) => !isDown(m)) ? idx : -1))
				.filter((idx) => idx !== -1)
			if (monsterGroups.length === 0) return

			this.pendingActionType = actionType
			store.setSubPhase('TARGET_SELECT')
			store.setSelectedTargetIndex(monsterGroups[0])
			// A dual wielder picks a target per weapon, so name the weapon.
			const weapon = this.pendingSlots[0] && this.pendingWeaponName()
			store.addLog(
				weapon
					? `> ${weapon}: select target group [1-${encounter.groups.length}]`
					: `> Select Target Group [1-${encounter.groups.length}]`,
			)
			this.bindTargetSelectInput(monsterGroups)
		}
	}

	/** The caster's spells that the game can cast so far. */
	public castableSpells(caster: PlayerCharacter) {
		const { spells, spellEffects, spellEffectTypes } =
			useContentStore.getState()
		const content = { effects: spellEffects, effectTypes: spellEffectTypes }
		return (caster.spellIds ?? []).flatMap((id) => {
			const spell = spells.get(id)
			return spell && canBeCast(spell, content) ? [spell] : []
		})
	}

	private promptSpell(caster: PlayerCharacter): void {
		const store = useGameStore.getState()
		if (this.castableSpells(caster).length === 0) {
			store.addLog(`> ${caster.name} has no spell to cast.`)
			return
		}
		store.setPendingCast({})
		store.setSubPhase('SPELL_SELECT')
		this.unbindInput?.()
		this.unbindInput = inputManager.registerHandler((key) =>
			this.handleSpellSelectInput(key),
		)
	}

	/** A number picks the spell, then the level, then the party member. */
	public handleSpellSelectInput(key: string): boolean {
		const store = useGameStore.getState()
		if (key === 'Escape') {
			this.clearPending()
			store.setSubPhase('ACTION_SELECT')
			store.addLog('> Casting cancelled.')
			this.bindPlanningInputs()
			return true
		}
		const caster = store.party[store.activeCharacter]
		const cast = store.pendingCast
		const choice = Number(key)
		if (!caster || !cast || !Number.isInteger(choice) || choice < 1) {
			return false
		}
		const { spells, classes, spellEffects, spellEffectTypes } =
			useContentStore.getState()
		const spell = spells.get(cast.spellId ?? '')

		if (!spell) {
			const picked = this.castableSpells(caster)[choice - 1]
			if (!picked) return true
			if (maxCastLevel(classes, caster, picked) < 1) {
				store.addLog(`> ${caster.name} lacks the spell points.`)
				return true
			}
			store.setPendingCast({ spellId: picked._id })
		} else if (cast.level === undefined) {
			if (choice > maxCastLevel(classes, caster, spell)) return true
			const content = { effects: spellEffects, effectTypes: spellEffectTypes }
			if (isPartySpell(spell, content)) {
				this.queueCast(caster, spell._id, choice)
			} else {
				store.setPendingCast({ ...cast, level: choice })
			}
		} else {
			const target = store.party[choice - 1]
			if (!target) return true
			if (hasStatus(target, 'dead')) {
				store.addLog(`> ${target.name} is dead.`)
				return true
			}
			this.queueCast(caster, cast.spellId!, cast.level, choice - 1)
		}
		return true
	}

	private queueCast(
		caster: PlayerCharacter,
		spellId: string,
		spellLevel: number,
		targetIndex?: number,
	): void {
		const store = useGameStore.getState()
		store.queueAction({
			actorId: caster.id,
			actionType: 'CAST_SPELL',
			spellId,
			spellLevel,
			target:
				targetIndex === undefined
					? undefined
					: { type: 'PARTY_MEMBER', index: targetIndex },
		})
		store.addLog(`> ${caster.name} queued: CAST_SPELL`)
		this.finishCommand()
	}

	/** On to the next character up, or to confirming the round. */
	private finishCommand(): void {
		const store = useGameStore.getState()
		this.clearPending()
		store.setSubPhase('ACTION_SELECT')
		store.setSelectedTargetIndex(-1)

		// Downed characters are skipped.
		const nextIndex = store.party.findIndex(
			(p, i) => i > store.activeCharacter && !isDown(p),
		)
		if (nextIndex >= 0) {
			store.setActiveCharacter(nextIndex)
			this.bindPlanningInputs()
		} else {
			store.setCombatPhase('CONFIRMATION')
			this.bindConfirmationInputs()
		}
	}

	private castOnTurn(
		actor: PlayerCharacter,
		action: QueuedAction,
		initiative: number,
	): void {
		const store = useGameStore.getState()
		const { spells, spellEffects, spellEffectTypes } =
			useContentStore.getState()
		const spell = spells.get(action.spellId ?? '')
		const target = store.party[action.target?.index ?? -1]
		if (!spell) return
		const { party, messages, light, buff } = castSpell(
			store.party,
			{
				casterId: actor.id,
				targetId: target?.id,
				spell,
				level: action.spellLevel ?? 1,
			},
			{ effects: spellEffects, effectTypes: spellEffectTypes },
		)
		store.setParty(party)
		if (light) useGameStore.setState({ partyLight: light })
		if (buff) useGameStore.setState({ partyBuff: buff })
		for (const m of messages) store.addLog(`> [${initiative}] ${m}`)
	}

	private handleTargetSelectInput(key: string): boolean {
		const store = useGameStore.getState()
		if (key === 'Escape') {
			store.setSubPhase('ACTION_SELECT')
			this.clearPending()
			store.addLog('> Target selection cancelled.')
			return true
		}

		const groupIndex = Number(key) - 1
		const encounter = store.encounter
		if (
			!isNaN(groupIndex) &&
			encounter &&
			groupIndex >= 0 &&
			groupIndex < encounter.groups.length
		) {
			if (this.pendingActionType) {
				this.commitAction(this.pendingActionType, groupIndex)
			}
			return true
		}
		return false
	}

	public createMonsterGroup(
		monsterTemplate: StoredDoc<MonsterDef>,
		count: number,
	): MonsterGroup {
		const monsters: ActiveMonster[] = []

		for (let i = 0; i < count; i++) {
			const hpValue = monsterTemplate.hp

			monsters.push({
				id: `${monsterTemplate.id}-${Date.now()}-${i}`,
				templateId: monsterTemplate._id,
				name: `${monsterTemplate.name} #${i + 1}`,
				hp: {
					current: hpValue,
					max: hpValue,
				},
				statuses: [],
			})
		}

		return {
			id: `group-${monsterTemplate.id}`,
			name: monsterTemplate.name,
			count: monsters.length,
			distance: monsterTemplate.distance ?? MELEE_DISTANCE,
			monsters,
		}
	}

	/**
	 * A random encounter ([Combat 24]): one monster picked by rarity from the
	 * candidates for this zone and terrain, as many as its `numberAppearing`
	 * rolls. Undefined when nothing can appear (an empty pool, nothing listing
	 * this terrain, a level that excludes everyone): no encounter is forced.
	 */
	public generateEncounter(
		zone: Zone,
		tile: TileDef | undefined,
		mode: Zone['randomEncounters'] = zone.randomEncounters,
	): ActiveEncounter | undefined {
		const config = zoneLoaderService.difficultyConfig(zone)
		const candidates = encounterCandidates(
			mode,
			tile as StoredDoc<TileDef> | undefined,
			config,
			useContentStore.getState().monsters.values(),
		)
		const monster = pickWeighted(candidates)
		if (!monster) {
			console.warn(
				`No monster can appear in "${zone.id}" on "${tile?.name}" ` +
					`(${mode ?? 'none'}), so there is no encounter.`,
			)
			return undefined
		}

		return {
			id: `enc-${Date.now()}`,
			zoneId: zone.id,
			difficultyLevel: config.level,
			groups: [this.createMonsterGroup(monster, rollNumberAppearing(monster))],
			phase: 'INIT',
		}
	}

	/**
	 * A set encounter ([Combat 7]): the placement's monster groups, each at its
	 * def's distance. A blank count is rolled from the def's numberAppearing; a
	 * unique monster is always one.
	 */
	public buildSetEncounter(
		zone: Zone,
		groups: EncounterGroup[],
	): ActiveEncounter | undefined {
		const defs = useContentStore.getState().monsters
		const built: MonsterGroup[] = []
		for (const g of groups) {
			const def = defs.get(g.defId)
			if (!def) {
				console.warn(`No monster def with _id '${g.defId}'`)
				continue
			}
			let count = g.count
			if (count === undefined) {
				count = 1
				if (!def.isUnique) {
					count = 0
					for (let i = 0; i < def.numberAppearing.count; i++) {
						count += Math.floor(Math.random() * def.numberAppearing.die) + 1
					}
				}
			}
			built.push(this.createMonsterGroup(def, count))
		}
		if (built.length === 0) return undefined
		return {
			id: `enc-${Date.now()}`,
			zoneId: zone.id,
			difficultyLevel: zoneLoaderService.difficultyLevel(zone),
			groups: built,
			phase: 'INIT',
		}
	}

	/** Drops a character's half-given command. */
	private clearPending(): void {
		this.pendingActionType = null
		this.pendingSlots = []
		this.pendingAttacks = []
		useGameStore.getState().setPendingHand(null)
		useGameStore.getState().setPendingCast(null)
	}

	private cancelTargetSelection(): void {
		const store = useGameStore.getState()
		this.clearPending()
		store.setSubPhase('ACTION_SELECT')
		store.setSelectedTargetIndex(-1)
		store.addLog('> Target selection cancelled.')
		this.bindPlanningInputs()
	}

	private commitAction(
		actionType: CombatActionType,
		targetGroupIndex?: number,
	): void {
		const store = useGameStore.getState()
		const party = store.party
		const currentChar = party[store.activeCharacter]
		if (!currentChar) return

		// A shot that can't be made is refused here, so the character can be
		// given something else to do ([Combat 38]).
		const group = store.encounter?.groups[targetGroupIndex ?? -1]
		const { items } = useContentStore.getState()
		const problem = !group
			? undefined
			: actionType === 'ATTACK'
				? shotProblem(currentChar, items, group.distance, this.pendingSlots[0])
				: actionType === 'THROW'
					? throwProblem(
							currentChar,
							items,
							group.distance,
							this.pendingSlots[0],
						)
					: undefined
		if (problem) {
			this.clearPending()
			store.addLog(`> ${problem}`)
			store.setSubPhase('ACTION_SELECT')
			store.setSelectedTargetIndex(-1)
			this.bindPlanningInputs()
			return
		}

		const weaponName = this.pendingSlots[0] && this.pendingWeaponName()
		const weaponSlot = this.pendingSlots.shift()
		const action: QueuedAction = {
			actorId: currentChar.id,
			actionType,
			...(targetGroupIndex !== undefined && {
				target: { type: 'MONSTER_GROUP', index: targetGroupIndex },
			}),
			...(weaponSlot && { weaponSlot }),
		}
		this.pendingAttacks.push(action)

		// A dual wielder's second weapon still needs a target ([Combat 27]).
		if (this.pendingSlots.length > 0) {
			store.addLog(
				`> ${currentChar.name} queued: ${actionType} (${weaponName})`,
			)
			const { items } = useContentStore.getState()
			// With a thrown weapon in either hand, the next one gets its own
			// command; otherwise it repeats the attack and only needs a target.
			if (commandsByHand(currentChar, items)) {
				this.pendingActionType = null
				store.setPendingHand(this.pendingSlots[0])
				store.setSubPhase('ACTION_SELECT')
				store.setSelectedTargetIndex(-1)
				this.bindPlanningInputs()
			} else {
				this.queueOrPromptTarget(actionType)
			}
			return
		}

		this.pendingAttacks.forEach((a) => store.queueAction(a))
		this.pendingAttacks = []
		store.addLog(
			`> ${currentChar.name} queued: ${actionType}${weaponName ? ` (${weaponName})` : ''}`,
		)

		this.finishCommand()
	}

	private bindConfirmationInputs(): void {
		this.unbindInput?.()
		this.unbindInput = inputManager.registerHandler((key) => {
			if (key === 'Enter') {
				this.executeRound()
				return true
			}
			if (key === 'Backspace') {
				this.resetPlanning()
				return true
			}
			return false
		})
	}

	/** The weapon in the next hand waiting for a target ([Combat 27]). */
	private pendingWeaponName(): string | undefined {
		const store = useGameStore.getState()
		const character = store.party[store.activeCharacter]
		const slot = this.pendingSlots[0]
		return character && slot
			? equippedWeapon(character, useContentStore.getState().items, slot)?.name
			: undefined
	}

	public resetPlanning(): void {
		const store = useGameStore.getState()
		this.clearPending()
		store.clearActionQueue()
		store.setActiveCharacter(0)
		store.addLog('> Planning phase reset.')
		this.startPlanning()
	}

	private resolvePartyAttack(
		actor: PlayerCharacter,
		targetGroupIndex: number,
		initiative: number,
		weaponSlot?: HandSlot,
		isThrow = false,
		defenseBonus = 0,
	): void {
		const store = useGameStore.getState()
		const encounter = store.encounter
		if (!encounter || !encounter.groups[targetGroupIndex]) return

		const targetGroup = encounter.groups[targetGroupIndex]

		const targetMonster = targetGroup.monsters.find((m) => !isDown(m))

		// Nobody left in the group: the attack is skipped silently ([Combat 20]).
		if (!targetMonster) return

		const { items, monsters, skills, classes } = useContentStore.getState()
		const problem = isThrow
			? throwProblem(actor, items, targetGroup.distance, weaponSlot)
			: shotProblem(actor, items, targetGroup.distance, weaponSlot)
		if (problem) {
			store.addLog(`> [${initiative}] ${problem}`)
			return
		}

		// The weapon, quality and strength are worked out in one place, so the
		// character sheet's range matches ([Inventory 46]). A dual wielder's
		// attack names its hand ([Combat 27]).
		const { weapon, roll, hit, ammo } = attackProfile(
			actor,
			items,
			weaponSlot,
			// Only a dual wielder's action names a hand.
			!!weaponSlot,
		)
		// Anything not shot or thrown has to be in melee.
		if (!isThrow && !weapon?.ammo && !inMelee(targetGroup)) {
			store.addLog(
				`> [${initiative}] ${actor.name} can't reach ${targetGroup.name}!`,
			)
			return
		}
		const def = monsters.get(targetMonster.templateId)
		const defense = (def?.defenseValue ?? 0) + defenseBonus
		const named = weapon && qualifiedName(weapon.name, weapon.qualifiers)
		// Hit or blocked ([Combat 43]).
		const attackRoll = characterAttackRoll(
			actor,
			weapon,
			isThrow,
			skills,
			classes,
		)
		// A spell's buff counts for melee, shots and throws ([Spells 9]).
		const buff = store.partyBuff
		attackRoll.bonus += buff?.toHit ?? 0
		if (rollToHit(attackRoll, defense)) {
			let damage = 0
			for (let i = 0; i < roll.count; i++) {
				damage += Math.floor(Math.random() * roll.die) + 1
			}
			// The monster's defense value takes points off the hit ([Combat 16]).
			damage = mitigate(hit(damage) + (buff?.damage ?? 0), defense)
			targetMonster.hp.current = Math.max(0, targetMonster.hp.current - damage)
			const verb = ammo ? 'shoots' : 'hits'
			store.addLog(
				!weapon
					? `> [${initiative}] ${actor.name} punches ${targetGroup.name} for ${damage} damage!`
					: isThrow
						? `> [${initiative}] ${actor.name} throws ${named} at ${targetGroup.name} for ${damage} damage!`
						: `> [${initiative}] ${actor.name} ${verb} ${targetGroup.name} with ${named} for ${damage} damage!`,
			)
		} else {
			const what = !weapon ? 'punch' : isThrow ? `thrown ${named}` : named
			store.addLog(
				`> [${initiative}] ${targetMonster.name} blocks ${actor.name}'s ${what}!`,
			)
		}

		// A blocked shot or throw is used up all the same.
		if (ammo) this.spendAmmo(actor, ammo.uid, weaponSlot)
		if (isThrow && weapon) this.spendThrown(actor, weapon.slot)

		if (targetMonster.hp.current <= 0) {
			targetMonster.statuses = withStatus(targetMonster.statuses ?? [], 'dead')
			store.addLog(`> ${targetMonster.name} is defeated!`)
		}

		store.setEncounter({ ...encounter })
	}

	/** One arrow, bolt or stone gone. The empty quiver stays ([Combat 38]). */
	private spendAmmo(
		actor: PlayerCharacter,
		uid: string,
		slot?: HandSlot,
	): void {
		const store = useGameStore.getState()
		const inventory = (actor.inventory ?? []).map((e) =>
			e.uid === uid ? { ...e, quantity: (e.quantity ?? 1) - 1 } : e,
		)
		const spent = { ...actor, inventory }
		store.setParty(store.party.map((p) => (p.id === actor.id ? spent : p)))
		// Says so as the last one leaves.
		const problem = shotProblem(
			spent,
			useContentStore.getState().items,
			0,
			slot,
		)
		if (problem) store.addLog(`> ${problem}`)
	}

	/** One thrown weapon gone from the hand's pile ([Combat 39]). */
	private spendThrown(actor: PlayerCharacter, slot: HandSlot): void {
		const store = useGameStore.getState()
		const result = throwOne(actor, slot)
		if (!result) return
		this.thrown.push(result.thrown)
		store.setParty(
			store.party.map((p) => (p.id === actor.id ? result.character : p)),
		)
		// Says so as the last one leaves.
		if (!result.character.equipment?.[slot]) {
			const def = useContentStore.getState().items.get(result.thrown.itemId)
			store.addLog(`> ${actor.name} has no ${def?.name ?? 'weapon'} left`)
		}
	}

	/** The fight is won: everything thrown goes back to who threw it. */
	private recoverThrownWeapons(): void {
		if (this.thrown.length === 0) return
		const store = useGameStore.getState()
		store.setParty(
			store.party.map((p) =>
				this.thrown.filter((t) => t.actorId === p.id).reduce(recoverThrown, p),
			),
		)
		this.thrown = []
		store.addLog('> The party recovers what it threw.')
	}

	private resolveMonsterAttack(
		m: ActiveMonster,
		distance: number,
		initiative: number,
		defenders: Set<string>,
	): void {
		const store = useGameStore.getState()
		// Sleepers and the unconscious can be targeted too ([Status 3]).
		const livingMembers = store.party.filter((p) => !hasStatus(p, 'dead'))
		if (livingMembers.length === 0) return
		const target =
			livingMembers[Math.floor(Math.random() * livingMembers.length)]
		// Picked by distance ([Combat 37]); nothing reaching means no attack.
		const { items, monsters } = useContentStore.getState()
		const def = monsters.get(m.templateId)
		const attack = monsterAttack(def, distance)
		if (!attack) return
		const roll = attack.damage
		// A helpless target takes every die at its highest ([Status 3]).
		const helpless =
			hasStatus(target, 'asleep') || hasStatus(target, 'unconscious')
		// A defender put to sleep or knocked out mid-round loses the bonus.
		const defense =
			defenseRating(target, items) +
			// Here and not in the rating, so the sheet doesn't show it.
			(target.classes?.length ? 0 : STARTER_DEFENSE_BONUS) +
			(defenders.has(target.id) && !helpless ? DEFEND_DEFENSE_BONUS : 0)
		// A helpless target is always hit; a block has none of a hit's effects.
		if (!helpless && !rollToHit(monsterAttackRoll(def?.level), defense)) {
			store.addLog(
				`> [${initiative}] ${target.name} blocks ${m.name}'s ${attack.name}!`,
			)
			return
		}
		let damage = 0
		for (let i = 0; i < roll.count; i++) {
			damage += helpless ? roll.die : Math.floor(Math.random() * roll.die) + 1
		}
		// The target's defense rating takes points off the hit ([Combat 16]).
		damage = mitigate(damage, defense)

		store.addLog(
			`> [${initiative}] ${m.name} hits ${target.name} with ${attack.name} for ${damage} damage!`,
		)
		const { character, outcome } = takeHit(target, damage)
		store.setParty(store.party.map((p) => (p.id === target.id ? character : p)))

		if (outcome === 'woke') store.addLog(`> ${target.name} wakes up!`)
		if (outcome === 'killed') {
			store.addLog(`> ${target.name} is killed by ${m.name}!`)
		}
		if (outcome === 'unconscious') {
			store.addLog(`> ${target.name} falls unconscious!`)
		}
		if (outcome === 'killed' || outcome === 'unconscious') {
			this.lastKiller = m.name
		}
	}

	private transitionToPostCombat(): void {
		const store = useGameStore.getState()
		store.setCombatPhase('POST_COMBAT')
		store.addLog('> Victory! All enemies are dead.')
		this.wakeSleepers()
		this.recoverThrownWeapons()
		this.grantXp()
		this.grantCurrency()
		this.loot = this.rollMonsterLoot()
		if (this.loot.length > 0) {
			store.addLog('> The monsters left something behind.')
		}
		store.addLog('> Press [ENTER] to return to exploration...')
		this.unbindInput?.()
		this.unbindInput = inputManager.registerHandler((key) => {
			if (key === ' ' || key === 'Enter') {
				this.finishCombat()
				return true
			}
			return false
		})
	}

	/** Everyone still asleep wakes when the encounter ends ([Status 3]). */
	private wakeSleepers(): void {
		const store = useGameStore.getState()
		store.setParty(wakeAll(store.party))
	}

	/**
	 * The encounter's XP, summed over its monsters and divided among the
	 * living characters, the unconscious included; the dead get no share
	 * ([Combat 15], [Status 3]).
	 */
	private grantXp(): void {
		const store = useGameStore.getState()
		const total = encounterXp(
			store.encounter,
			useContentStore.getState().monsters,
		)
		const survivors = store.party.filter((p) => !hasStatus(p, 'dead'))
		const share = xpShare(total, survivors.length)
		if (share === 0) {
			store.setCombatGains({ xpEach: 0, recipients: [] })
			return
		}
		store.setParty(
			store.party.map((p) => (hasStatus(p, 'dead') ? p : addXp(p, share))),
		)
		for (const p of survivors) store.addLog(`> ${p.name} gains ${share} XP.`)
		store.setCombatGains({
			xpEach: share,
			recipients: survivors.map((p) => p.name),
		})
	}

	/**
	 * What the beaten monsters carried, shared among the living, conscious
	 * characters, each share rounded up ([Currency 12], [Status 3]). A flee
	 * never gets here.
	 */
	private grantCurrency(): void {
		const store = useGameStore.getState()
		const living = store.party.filter(
			(p) => !hasStatus(p, 'dead') && !hasStatus(p, 'unconscious'),
		)
		const share = currencyShare(
			encounterCurrency(store.encounter, useContentStore.getState().monsters),
			living.length,
		)
		const coins = CURRENCIES.filter((c) => share[c])
		if (coins.length === 0) return
		store.setParty(
			store.party.map((p) =>
				living.includes(p)
					? coins.reduce((m, c) => addCurrency(m, c, share[c] ?? 0), p)
					: p,
			),
		)
		// What is shown is what was handed out, not what the monsters rolled.
		const total: CharacterCurrency = {}
		for (const c of coins) total[c] = (share[c] ?? 0) * living.length
		store.addLog(`> The party collects ${currencyText(total)}.`)
		const gains = useGameStore.getState().combatGains
		if (gains) store.setCombatGains({ ...gains, currency: total })
	}

	/**
	 * Individual treasure (DATA-MODEL.md 10): each beaten monster's loot
	 * table, rolled once per monster, merged into give menu lines.
	 */
	private rollMonsterLoot(): PoolItem[] {
		const store = useGameStore.getState()
		const content = useContentStore.getState()
		const ctx = {
			tables: content.lootTables,
			items: content.items,
			config: zoneLoaderService.configFor(store.currentZone),
		}
		const lines: PoolItem[] = []
		for (const group of store.encounter?.groups ?? []) {
			for (const m of group.monsters) {
				const tableId = content.monsters.get(m.templateId)?.lootTableId
				if (tableId) lines.push(...rollLootTable(tableId, ctx))
			}
		}
		return buildPool(lines, content.items)
	}

	private evaluateCombatOutcome(): void {
		const store = useGameStore.getState()
		const encounter = store.encounter

		// Check Victory
		const allEnemiesDefeated = encounter?.groups.every((g) =>
			g.monsters.every((m) => isDown(m)),
		)
		if (allEnemiesDefeated) {
			store.addLog('> Victory! All enemies defeated.')
			// need function
			// this.finishCombatVictory()
			this.transitionToPostCombat()
			return
		}

		// Check Wipe: a party that is only asleep fights on ([Status 3]).
		const partyWiped = store.party.every(
			(p) => hasStatus(p, 'dead') || hasStatus(p, 'unconscious'),
		)
		if (partyWiped) {
			this.transitionToGameOver()
			return
		}

		// Continue to next round. Each sleeper rolls to wake first, so one who
		// does can be given a command ([Status 3]).
		this.rollSleepers()
		store.clearActionQueue()
		store.setActiveCharacter(0)
		this.startPlanning()
	}

	private rollSleepers(): void {
		const store = useGameStore.getState()
		const { party, woken } = rollToWake(store.party)
		store.setParty(party)
		for (const p of woken) store.addLog(`> ${p.name} wakes up!`)
	}

	/**
	 * A party wipe ([Combat 26]): tell the player and wait for Space. Nothing
	 * else does anything meanwhile, so the swallowed keys never reach the map.
	 */
	private transitionToGameOver(): void {
		const store = useGameStore.getState()
		store.setSlainBy(this.lastKiller ?? 'the monsters')
		store.setCombatPhase('GAME_OVER')
		store.addLog('> Your party has fallen... Game Over.')
		this.unbindInput?.()
		this.unbindInput = inputManager.registerHandler((key) => {
			if (key === ' ') this.endGameOver()
			return true
		})
	}

	/**
	 * Leaves a lost game for the main menu. There is no saved game, so the
	 * party, the encounter, the log and the position are cleared; the saved
	 * characters are untouched (damage only reached the party's copies). The
	 * zone and the flags are reset by Start New Game itself.
	 */
	public endGameOver(): void {
		const store = useGameStore.getState()
		this.cleanup()
		this.onExitCombat = undefined
		this.lastKiller = null
		store.setEncounter(null)
		store.setCombatGains(null)
		store.setSlainBy(null)
		store.clearActionQueue()
		store.setActiveCharacter(0)
		store.setSubPhase('ACTION_SELECT')
		store.setSelectedTargetIndex(-1)
		store.setParty([])
		store.setPlayerPosition(DEFAULT_STARTING_POSITION)
		useGameStore.setState({ combatPhase: null, logs: [], latestLogCount: 0 })
		store.setScreen('MAIN_MENU')
	}

	/**
	 * One round in initiative order ([Combat 17]). Everyone still up rolls
	 * their initiative once, highest acts first, and the party wins ties (then
	 * party order, then monster order). Whether someone is still up is checked
	 * on their turn, so one who fell earlier in the round doesn't act.
	 */
	public executeRound(): void {
		const store = useGameStore.getState()
		store.setCombatPhase('EXECUTING')
		store.addLog('> Round executing...')
		const queue = store.actionQueue
		const { items, monsters: monsterDefs } = useContentStore.getState()
		const d6 = () => Math.floor(Math.random() * 6) + 1

		type Turn =
			| {
					side: 'party'
					id: string
					action: QueuedAction
					initiative: number
			  }
			| {
					side: 'monster'
					monster: ActiveMonster
					groupIndex: number
					initiative: number
			  }

		// Rolled before anything else; the move itself waits for the group's
		// turn ([Combat 36]).
		const advancing = rollAdvances(store.encounter?.groups ?? [], monsterDefs)
		const advanced = new Set<number>()

		// Defending counts for the whole round ([Combat 31]), so who does it is
		// settled before anyone acts.
		const defenders = new Set(
			queue.filter((a) => a.actionType === 'DEFEND').map((a) => a.actorId),
		)
		// A group out of melee that isn't advancing and can't reach the party.
		const defendingGroups = new Set(
			(store.encounter?.groups ?? []).flatMap((g, i) =>
				!advancing.has(i) &&
				!inMelee(g) &&
				g.monsters.every(
					(m) =>
						isDown(m) ||
						!monsterAttack(monsterDefs.get(m.templateId), g.distance),
				)
					? [i]
					: [],
			),
		)
		const unannounced = new Set(defendingGroups)

		// One turn per queued action, so a dual wielder's two attacks each roll
		// their own initiative with their own weapon ([Combat 27]).
		const turns: Turn[] = [
			...store.party
				.filter((p) => !isDown(p))
				.flatMap((p) =>
					queue
						.filter((a) => a.actorId === p.id)
						.map((action): Turn => ({
							side: 'party',
							id: p.id,
							action,
							initiative: initiativeRating(p, items, action.weaponSlot) + d6(),
						})),
				),
			...(store.encounter?.groups ?? []).flatMap((g, groupIndex) =>
				g.monsters
					.filter((m) => !isDown(m))
					.map((m): Turn => ({
						side: 'monster',
						monster: m,
						groupIndex,
						initiative:
							(monsterDefs.get(m.templateId)?.initiative ?? BASE_INITIATIVE) +
							d6(),
					})),
			),
		]
		// Highest first. The sort is stable, so the party-then-monsters order
		// above is the tie-break.
		turns.sort((a, b) => b.initiative - a.initiative)

		for (const turn of turns) {
			if (turn.side === 'monster') {
				if (isDown(turn.monster)) continue
				const group = useGameStore.getState().encounter?.groups[turn.groupIndex]
				if (!group) continue
				// The group's turn is that of its first member to act. A group the
				// party already reached has nowhere to go, so it fights.
				if (advancing.delete(turn.groupIndex) && !inMelee(group)) {
					this.advanceGroup(turn.groupIndex, turn.initiative)
					advanced.add(turn.groupIndex)
					continue
				}
				// Said once per group. If the party has since advanced into its
				// reach, it attacks instead.
				if (
					unannounced.has(turn.groupIndex) &&
					!monsterAttack(
						monsterDefs.get(turn.monster.templateId),
						group.distance,
					)
				) {
					unannounced.delete(turn.groupIndex)
					store.addLog(
						`> [${turn.initiative}] ${group.name} takes a defensive stance!`,
					)
					continue
				}
				// A group that moved attacks with nobody this round.
				if (!advanced.has(turn.groupIndex)) {
					this.resolveMonsterAttack(
						turn.monster,
						group.distance,
						turn.initiative,
						defenders,
					)
				}
				continue
			}
			const actor = useGameStore.getState().party.find((p) => p.id === turn.id)
			if (!actor || isDown(actor)) continue // Skip if downed
			const action = turn.action

			if (action.actionType === 'ATTACK' || action.actionType === 'THROW') {
				const targetIdx = action.target?.index ?? 0
				this.resolvePartyAttack(
					actor,
					targetIdx,
					turn.initiative,
					action.weaponSlot,
					action.actionType === 'THROW',
					defendingGroups.has(targetIdx) ? DEFEND_DEFENSE_BONUS : 0,
				)
			} else if (action.actionType === 'DEFEND') {
				store.addLog(
					`> [${turn.initiative}] ${actor.name} takes a defensive stance!`,
				)
			} else if (action.actionType === 'CAST_SPELL') {
				this.castOnTurn(actor, action, turn.initiative)
			} else if (action.actionType === 'ADVANCE') {
				this.advanceParty(turn.initiative)
			}
		}

		// Round Cleanup & Transition Check
		// A round is a minute on the clock ([Time 14]).
		store.passTime(1)
		this.evaluateCombatOutcome()
	}

	private advanceGroup(groupIndex: number, initiative: number): void {
		const store = useGameStore.getState()
		const encounter = store.encounter
		const group = encounter?.groups[groupIndex]
		if (!encounter || !group) return
		group.distance = closerBy10(group.distance)
		store.addLog(
			`> [${initiative}] ${group.name} advances to ${group.distance}'!`,
		)
		store.setEncounter({ ...encounter })
	}

	private advanceParty(initiative: number): void {
		const store = useGameStore.getState()
		const encounter = store.encounter
		if (!encounter) return
		for (const group of encounter.groups) {
			group.distance = closerBy10(group.distance)
		}
		store.addLog(`> [${initiative}] The party advances!`)
		store.setEncounter({ ...encounter })
	}

	public finishCombat(): void {
		const store = useGameStore.getState()
		this.cleanup()
		store.setEncounter(null)
		store.setCombatGains(null)
		store.setScreen('WORLD_MAP')
		store.clearActionQueue()
		this.onExitCombat?.('won')
		// What the monsters left goes into the give menu, on the map; what
		// nobody takes is left on the party's cell. Nothing rolled, no menu.
		const loot = this.loot
		this.loot = []
		if (loot.length > 0) {
			const pos = useGameStore.getState().playerPosition
			useGameStore.getState().setGivePool({ pos, items: loot })
		}
	}

	public flee(): void {
		const store = useGameStore.getState()
		this.cleanup()
		store.setEncounter(null)
		store.setScreen('WORLD_MAP')
		this.wakeSleepers()
		// What was thrown stays behind ([Combat 39]).
		this.thrown = []
		store.addLog('> You fled from combat!')
		this.onExitCombat?.('fled')
	}

	public cleanup(): void {
		this.unbindInput?.()
	}
}

export const combatEngine = new CombatEngine()
