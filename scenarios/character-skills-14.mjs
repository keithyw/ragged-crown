// [Character Skills 14]: the game rolls skill checks.
//
// The trapped chest isn't placed in any sandbox zone, so each scenario puts a
// copy in the save. The other cases (no fallback, a blank or custom target, a
// limit) are interactions on a placed wall, which has none of its own.
import { api } from './helpers.mjs'

// Sandbox content.
const ZONE = '6b2ceedf1195a9ccfe58a559' // STARTING_INN_EXTERIOR
const CHEST = '6b36af58306270286554586c' // TRAPPED_CHEST
const WALL = '6ad5573443d8a912d615bc6a'
const PICK = '6b3699140ba3ecaef8351afe' // lock picking
const DISARM = '6b36af4b306270286554586b'
const DAGGER = '6b3012c5f20cdcd3f1fa7832'

const AT = { x: 2, y: 9 }
const CELL = '3,9' // one step right of the party
const UID = 'scenario-thing'

export const card = 'Character Skills 14'

export const criteria = {
	die: 'The die is one constant, easy to change.',
	rolls:
		'A chosen character with the skill rolls, and a success or a failure leads to the result the designer set.',
	lacks: "A character without the skill can't try, and the player is told so.",
	seen: 'The player sees whether the check succeeded.',
}

export const manual = [
	'How the messages read, and whether 1d8 per level feels right.',
	'The die being "easy to change": it is SKILL_CHECK_DIE in src/constants/skills.ts.',
]

// Ann (1) has both skills, Bea (2) has neither.
const setup = async (game, defId, extra = {}) => {
	await game.start({
		zone: ZONE,
		pos: AT,
		hp: 40,
		zones: {
			[ZONE]: {
				placed: [
					{
						cell: CELL,
						uid: UID,
						added: { uid: UID, defKind: 'object', defId, ...extra },
					},
				],
			},
		},
	})
	await game.store(`useGameStore.setState(s=>({party:s.party.map((p,i)=>
		i?p:{...p,skills:[{skillId:'${PICK}',points:2},
			{skillId:'${DISARM}',points:1}]})}))`)
}

/** A wall that answers one command with the given interaction. */
const thing = (game, interaction, customValues) =>
	setup(game, WALL, {
		interactions: [{ id: 'a', ...interaction }],
		customValues,
	})

const say = (text) => ({ type: 'SHOW_DIALOG', text })
const check = (targetNumber) => ({
	type: 'SKILL_CHECK',
	skillId: PICK,
	...(targetNumber && { targetNumber }),
})

/** Presses the keys and returns the new state and the messages, oldest first. */
const act = async (game, ...keys) => {
	const before = (await game.state()).logs.length
	await game.keys(...keys)
	const s = await game.state()
	const said = s.logs.slice(0, s.logs.length - before).reverse()
	return { s, said, text: said.join(' | ') }
}

const flags = (game) =>
	game.store(
		`return useGameStore.getState().zoneFlags['${ZONE}']?.['${UID}'] ?? {}`,
	)
const prompt = (game) =>
	game.store(`return useGameStore.getState().objectUsePrompt?.step ?? null`)

const names = async () => {
	const skills = await api('skills')
	const of = (id) => skills.find((s) => s._id === id).name
	return { pick: of(PICK), disarm: of(DISARM) }
}

export const scenarios = [
	{
		name: 'The die',
		covers: ['die'],
		async run(game, ok) {
			await setup(game, WALL)
			const r = await game.js(`
				const {rollSkillCheck}=await import('/src/utils/skills.ts');
				const {SKILL_CHECK_DIE:die}=await import('/src/constants/skills.ts');
				return {die,high:rollSkillCheck(3,1,()=>0.999).total,
					low:rollSkillCheck(3,4,()=>0)}`)
			ok('die', 'it is a d8', r.die === 8, String(r.die))
			ok('die', 'one per level, added up', r.high === 3 * r.die, r.high)
			ok('die', 'with no base dice', r.low.total === 3 && !r.low.success)
		},
	},
	{
		name: 'The chest, without the skills',
		covers: ['lacks'],
		async run(game, ok) {
			await setup(game, CHEST)
			let r = await act(game, 's', 'ArrowRight', '2')
			ok(
				'lacks',
				'search: no roll, the fallback says why',
				r.text.includes("don't know how to disarm") &&
					!/succeeds|fails/.test(r.text),
				r.text,
			)
			r = await act(game, 'u', 'ArrowRight', '2')
			ok(
				'lacks',
				'use: no item asked, the fallback says why',
				r.text.includes("don't know how to work this lock") &&
					!(await prompt(game)),
				r.text,
			)
			const f = await flags(game)
			ok('lacks', 'and nothing changed', !f.trapGone && !f.unlocked)
		},
	},
	{
		name: 'The chest: disarm, fail the lock, pick it, open it',
		covers: ['rolls', 'seen'],
		async run(game, ok) {
			const n = await names()
			await setup(game, CHEST)

			await game.rand(0.99)
			let r = await act(game, 's', 'ArrowRight', '1')
			ok(
				'seen',
				'the disarm result and numbers show first',
				r.said[0] === `> ${n.disarm} succeeds! (8 vs 4)`,
				r.text,
			)
			ok(
				'rolls',
				'success: disarmed, unhurt',
				r.text.includes('trap is disarmed') &&
					(await flags(game)).trapGone &&
					r.s.party[0].hp === 40,
				r.text,
			)

			await game.rand(0)
			r = await act(game, 'u', 'ArrowRight', '1')
			ok(
				'seen',
				'a failed pick shows its numbers',
				r.said[0] === `> ${n.pick} fails! (2 vs 4)`,
				r.text,
			)
			ok(
				'rolls',
				'failure: the lock holds',
				r.text.includes('The lock holds') && !(await flags(game)).unlocked,
				r.text,
			)

			// A 2 on each die: exactly the target.
			await game.rand(0.2)
			r = await act(game, 'u', 'ArrowRight', '1')
			ok(
				'rolls',
				'reaching the target number succeeds, and a retry is allowed',
				r.said[0] === `> ${n.pick} succeeds! (4 vs 4)` &&
					(await flags(game)).unlocked,
				r.text,
			)
			await game.shot('unlocked')
			r = await act(game, 'o', 'ArrowRight')
			ok(
				null,
				'the unlocked chest opens with no roll',
				!/succeeds|fails|locked/.test(r.text) &&
					!r.s.placements[CELL]?.some((p) => p.uid === UID),
				r.text,
			)
		},
	},
	{
		name: 'The chest: a failed disarm',
		covers: ['rolls', 'seen'],
		async run(game, ok) {
			const n = await names()
			await setup(game, CHEST)
			await game.rand(0)
			const r = await act(game, 's', 'ArrowRight', '1')
			ok(
				'seen',
				'the failure shows first',
				r.said[0] === `> ${n.disarm} fails! (1 vs 4)`,
				r.text,
			)
			ok(
				'rolls',
				'the needle strikes for 4 and the trap is used up',
				r.text.includes('needle strikes') &&
					r.s.party[0].hp === 36 &&
					(await flags(game)).trapGone,
				`${r.s.party[0].hp} ${r.text}`,
			)
		},
	},
	{
		name: 'No fallback: the message replaces the hint',
		covers: ['lacks'],
		async run(game, ok) {
			const n = await names()
			for (const on of ['SEARCH', 'OPEN']) {
				await thing(game, {
					on,
					conditions: [check(4)],
					actions: [say('done')],
					hint: 'a hint',
				})
				const key = on === 'SEARCH' ? 's' : 'o'
				const r = await act(game, key, 'ArrowRight', '2')
				ok(
					'lacks',
					`${on}: told so, in place of the hint`,
					r.said.length === 1 &&
						r.said[0] === `> You can't do that without ${n.pick}!`,
					r.text,
				)
			}
			await game.shot('without the skill')
		},
	},
	{
		name: 'Use with an item and a check',
		covers: ['lacks', 'rolls'],
		async run(game, ok) {
			const n = await names()
			await thing(game, {
				on: 'USE',
				conditions: [{ type: 'HAS_ITEM', itemId: DAGGER, amount: 1 }, check(4)],
				actions: [say('done')],
			})
			await game.keys('u', 'ArrowRight', '2')
			ok(null, 'an item is still asked for', (await prompt(game)) === 'item')
			let r = await act(game, 'Enter')
			ok(
				'lacks',
				'the skill message, not "Cannot use item"',
				r.said[0] === `> You can't do that without ${n.pick}!`,
				r.text,
			)
			await game.rand(0.99)
			await game.keys('u', 'ArrowRight', '1')
			r = await act(game, 'Enter')
			ok(
				'rolls',
				'with the skill and the item it rolls and runs',
				r.said[0] === `> ${n.pick} succeeds! (16 vs 4)` &&
					r.said[1] === '> done',
				r.text,
			)
		},
	},
	{
		name: 'A target left blank, or set on the placement',
		covers: ['rolls', 'seen'],
		async run(game, ok) {
			const n = await names()
			const custom = {
				on: 'SEARCH',
				conditions: [
					{ type: 'SKILL_CHECK', skillId: PICK, custom: true, slot: 'dc' },
				],
				actions: [say('done')],
				failActions: [say('no')],
			}
			await thing(game, custom, { dc: { type: 'SKILL_CHECK' } })
			await game.rand(0)
			let r = await act(game, 's', 'ArrowRight', '1')
			ok(
				'seen',
				'blank: succeeds with no numbers',
				r.said[0] === `> ${n.pick} succeeds!` && r.said[1] === '> done',
				r.text,
			)

			await thing(game, custom, {
				dc: { type: 'SKILL_CHECK', targetNumber: 9 },
			})
			await game.rand(0)
			r = await act(game, 's', 'ArrowRight', '1')
			ok(
				'rolls',
				'the placement’s 9 is rolled against',
				r.said[0] === `> ${n.pick} fails! (2 vs 9)` && r.said[1] === '> no',
				r.text,
			)
		},
	},
	{
		name: 'A failed roll uses up no limit',
		covers: ['rolls'],
		async run(game, ok) {
			await thing(game, {
				on: 'SEARCH',
				limit: 1,
				conditions: [check(4)],
				actions: [say('done')],
				failActions: [say('no')],
			})
			await game.rand(0)
			await act(game, 's', 'ArrowRight', '1')
			await game.rand(0.99)
			let r = await act(game, 's', 'ArrowRight', '1')
			ok('rolls', 'it can be tried again', r.text.includes('done'), r.text)
			r = await act(game, 's', 'ArrowRight', '1')
			ok(
				'rolls',
				'and a success does use it up',
				!r.text.includes('done') && !r.text.includes('succeeds'),
				r.text,
			)
		},
	},
]
