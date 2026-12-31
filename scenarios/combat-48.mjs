// [Combat 48]: a set encounter in the vale after NPC recruitment.
import { api, NO_ENCOUNTERS } from './helpers.mjs'

// Sandbox content.
const VALE = '6b2ceedf1195a9ccfe58a559'
const INN = '6b2dcacb1195a9ccfe58a567'
const BRAMLY = '6b29ccb60139b35095d1faed'
const GRIM = '6b29c83a0139b35095d1faec'
const FIGHT = '4489e644-5c75-4fd2-9ecf-a68469166912' // placement uid
const COVER = 'e91c6b34-0d8a-4752-a3f1-4c7e2b95d608' // hides the caravan
const SWORD = '6af9730fe6487d364577923b'
const ARMOR = '6b316589cde72aec8fa9e0cf'
const GOLD = '6ad819351fd27659fe6b3edb'
// Metal armor added after this card; "so far" doesn't cover it.
const LATER_ARMOR = [
	'SCALE_ARMOR',
	'SCALE_LEGGINGS',
	'CHAIN_MAIL',
	'SPLINT_ARMOR',
	'BANDED_ARMOR',
	'PLATE_ARMOR',
]

export const card = 'Combat 48'

export const criteria = {
	fight:
		'With Bramly in the party, stepping onto x12 y9 shows the speech and starts the fight. After fleeing, stepping onto it again restarts it.',
	noBramly:
		"Without Bramly, x12 y9 shows Grimarrow's first message and the party walks on.",
	second:
		"Without Bramly and before the win, x13 y9 shows Grimarrow's second message.",
	caravan:
		'The caravan does nothing unless the bandits are beaten and both Bramly and Grimarrow are in the party.',
	leader: 'A level 2 bandit leader, with a sprite.',
	armor: 'Studded leather armor, better than any armor so far, with a sprite.',
	loot: 'Winning always gives the long sword, the studded leather armor and 20 gold in total on top of the bandits’ usual coins. Other road bandits are unchanged.',
	message:
		'After the win, x13 y9 shows Bramly’s message once, if Bramly is in the party.',
	hits: 'Bramly hits clearly more often than the starting characters.',
}

export const manual = [
	'[Interactions 28], [Interactions 31], [Tools: Portals 9]: their tool forms (cards of their own).',
	'How the leader’s and the armor’s sprites look.',
	'How the messages read, and how hard the fight is (the party here has 400 HP).',
]

// The party just before the encounter, with the caravan already there.
const atVale = (game, options) =>
	game.start({
		zone: VALE,
		pos: { x: 11, y: 9 },
		zones: { [VALE]: { removed: [COVER] } },
		...options,
	})

const at = (s, x, y) => s.pos.x === x && s.pos.y === y
const has = (s, uid) =>
	Object.values(s.placements)
		.flat()
		.some((p) => p.uid === uid)
const said = (s, text) => s.logs.join().includes(text)
// Messages added since `before`, newest first.
const since = (s, before) => s.logs.slice(0, s.logs.length - before.logs.length)
const lootOk = (give) =>
	[SWORD, ARMOR].every((id) => give.some((x) => x.itemId === id)) &&
	give.some((x) => x.itemId === GOLD && x.quantity === 20)

export const scenarios = [
	{
		name: 'Content',
		covers: ['leader', 'armor', 'loot'],
		async run(game, check) {
			const [monsters, items, sprites] = await Promise.all(
				['monsters', 'items', 'sprites'].map(api),
			)
			const spriteIds = new Set(sprites.map((s) => s._id))
			const leader = monsters.find((m) => m.id === 'BANDIT_LEADER')
			const bandit = monsters.find((m) => m.id === 'BANDIT')
			check('leader', 'the leader is level 2', leader?.level === 2)
			check('leader', 'and has a sprite', spriteIds.has(leader?.spriteId))

			const armor = items.find((i) => i._id === ARMOR)
			const rivals = items.filter(
				(i) =>
					i.kind === 'armor' &&
					i.type === armor.type &&
					i._id !== ARMOR &&
					!LATER_ARMOR.includes(i.id),
			)
			check(
				'armor',
				'better than the other chest armor (not counting later metal)',
				rivals.every((i) => i.defenseValue < armor.defenseValue),
				rivals.map((i) => `${i.id} ${i.defenseValue}`).join(),
			)
			check('armor', 'and has a sprite', spriteIds.has(armor.spriteId))

			check(
				'loot',
				'road bandits don’t share the leader’s loot',
				bandit.lootTableId !== leader.lootTableId,
			)
		},
	},
	{
		name: 'Grimarrow without Bramly',
		covers: ['noBramly', 'second', 'caravan'],
		async run(game, check) {
			await atVale(game, { npcs: [GRIM] })
			await game.key('ArrowRight')
			let s = await game.state()
			check(
				'noBramly',
				"x12 shows Grimarrow's first message",
				said(s, 'senses something amiss') && at(s, 12, 9),
			)
			check('noBramly', 'no fight', !s.phase)
			await game.shot('no-bramly x12')
			await game.key('ArrowRight')
			s = await game.state()
			check('noBramly', 'the party walks on', at(s, 13, 9))
			check(
				'second',
				"x13 shows Grimarrow's second message",
				said(s, 'shakes his head'),
			)
			await game.keys('ArrowRight', 'e')
			s = await game.state()
			check(
				'caravan',
				'shut without Bramly, before the win',
				at(s, 14, 9) && s.zone === 'STARTING_INN_EXTERIOR',
				s.logs[0],
			)
		},
	},
	{
		name: 'Both: flee, save, reload, win, leave',
		covers: ['fight', 'caravan', 'loot', 'message'],
		async run(game, check) {
			await atVale(game, { npcs: [GRIM, BRAMLY], hp: 400 })
			await game.key('ArrowRight', 200)
			let s = await game.state()
			check(
				'fight',
				'the speech shows',
				[
					'recognize you at the inn',
					'Who are these kids',
					'Get rid of them',
				].every((t) => said(s, t)),
			)
			check(
				'fight',
				'4 bandits and a leader, in melee',
				JSON.stringify(s.groups) ===
					JSON.stringify([
						['Bandit leader', 1, 10],
						['Road bandit', 4, 10],
					]),
				JSON.stringify(s.groups),
			)
			await game.shot('fight')

			await game.rand(0)
			await game.key('r', 200)
			await game.rand(NO_ENCOUNTERS)
			s = await game.state()
			check(
				null,
				'fleeing sets no flag and keeps the encounter',
				!s.flags.roadBanditsBeaten && has(s, FIGHT) && !s.phase,
				s.logs[0],
			)
			const fled = s
			await game.key('ArrowRight', 200)
			s = await game.state()
			check(
				null,
				'x13 is plain ground after fleeing',
				at(s, 13, 9) && !/Bramly|Grimarrow/.test(since(s, fled).join()),
				since(s, fled).join(' | '),
			)
			await game.keys('ArrowRight', 'e')
			s = await game.state()
			check(
				'caravan',
				'shut after fleeing',
				at(s, 14, 9) && s.zone === 'STARTING_INN_EXTERIOR',
				s.logs[0],
			)

			// Save under the loaded title, confirm, and load it again.
			await game.key('q', 200)
			await game.key('Enter', 200)
			await game.key('y', 500)
			check(null, 'saved', said(await game.state(), 'Game saved'))
			await game.reload()
			s = await game.state()
			check(
				null,
				'reloaded at the caravan, still not beaten',
				at(s, 14, 9) && !s.flags.roadBanditsBeaten && has(s, FIGHT),
			)
			await game.keys('ArrowLeft', 'ArrowLeft')
			s = await game.state()
			check('fight', 'stepping on it again restarts the fight', s.phase)

			await game.rand(undefined)
			const end = await game.fight()
			check(null, 'the fight is won', end === 'POST_COMBAT', end)
			await game.rand(NO_ENCOUNTERS)
			await game.key('Enter', 300)
			s = await game.state()
			check(
				null,
				'winning sets the flag and clears the encounter',
				s.flags.roadBanditsBeaten === true && !has(s, FIGHT),
			)
			check(
				'loot',
				'the sword, the armor and 20 gold are offered',
				lootOk(s.give?.items ?? []),
			)
			await game.shot('loot')

			// Character 5 takes everything, then close the give menu.
			await game.keys('t', '5', 'Escape')
			if ((await game.state()).give) await game.key('Escape')
			await game.key('ArrowRight', 200)
			const messages = async () =>
				(await game.state()).logs.filter((l) =>
					l.includes('Ruedar is our destination'),
				).length
			check('message', "x13 shows Bramly's message", (await messages()) === 1)
			await game.keys('ArrowLeft', 'ArrowRight')
			check('message', 'only once', (await messages()) === 1)

			const before = (await game.state()).party.map((p) => p.xp)
			await game.key('ArrowRight')
			await game.key('e', 1500)
			s = await game.state()
			check(
				'caravan',
				'takes the party to Ruedar once all pass',
				s.zone === 'RUEDAR_TOWN_ENTRANCE',
				s.zone,
			)
			check(
				null,
				'each starting character gains 500 XP',
				s.party.slice(0, 4).every((p, i) => p.xp - before[i] === 500),
			)
			await game.shot('ruedar')
		},
	},
	{
		name: 'Beaten, but someone is missing',
		covers: ['caravan'],
		async run(game, check) {
			for (const [who, npcs] of [
				['Bramly', [GRIM]],
				['Grimarrow', [BRAMLY]],
				['both of them', []],
			]) {
				await atVale(game, {
					npcs,
					pos: { x: 14, y: 9 },
					flags: { roadBanditsBeaten: true },
				})
				await game.key('e', 600)
				const s = await game.state()
				check(
					'caravan',
					`beaten, shut without ${who}`,
					s.zone === 'STARTING_INN_EXTERIOR',
					s.logs[0],
				)
			}
		},
	},
	{
		name: 'Neither recruit',
		covers: [],
		async run(game, check) {
			await atVale(game, {})
			const before = await game.state()
			await game.keys('ArrowRight', 'ArrowRight')
			const s = await game.state()
			check(
				null,
				'neither recruit: no fight and no message',
				!s.phase &&
					at(s, 13, 9) &&
					since(s, before).every((l) => l.includes('Moved to')),
				since(s, before).join(' | '),
			)
		},
	},
	{
		name: 'Bramly without Grimarrow',
		covers: ['fight'],
		async run(game, check) {
			await atVale(game, { npcs: [BRAMLY] })
			await game.key('ArrowRight', 200)
			check('fight', 'Bramly alone starts it', (await game.state()).phase)
		},
	},
	{
		name: 'The party is wiped out',
		covers: [],
		async run(game, check) {
			await atVale(game, { npcs: [GRIM, BRAMLY] })
			await game.store(`useGameStore.setState(s=>({party:s.party.map(p=>
				({...p,equipment:{},hp:{current:1,max:p.hp.max}}))}))`)
			await game.key('ArrowRight', 200)
			await game.key('f')
			// Everyone defends, and every roll goes the bandits' way.
			for (let i = 0; i < 400; i++) {
				const { combat } = await game.state()
				if (combat === 'GAME_OVER' || combat === 'POST_COMBAT') break
				const planning = combat === 'PLANNING'
				await game.rand(planning ? undefined : 0)
				await game.key(planning ? 'd' : 'Enter', 5)
			}
			let s = await game.state()
			check(null, 'a wipe is game over', s.combat === 'GAME_OVER', s.combat)
			await game.rand(undefined)
			await game.key(' ', 300)
			s = await game.state()
			check(null, 'back at the main menu', s.screen === 'MAIN_MENU')
			await game.key('6')
			await game.key('Enter', 1500)
			s = await game.state()
			check(
				null,
				'the save still loads',
				s.zone === 'STARTING_INN_EXTERIOR' && s.party.length === 6,
			)
		},
	},
	{
		name: 'Unconditional portals and the caravan signal',
		covers: [],
		async run(game, check) {
			await game.start({
				zone: INN,
				pos: { x: 4, y: 9 },
				npcs: [GRIM, BRAMLY],
				flags: { caravanArranged: true },
			})
			await game.key('e', 1000)
			let s = await game.state()
			check(
				null,
				'the inn door leads outside',
				s.zone === 'STARTING_INN_EXTERIOR',
			)
			check(
				null,
				'the caravan arrives',
				said(s, 'sharp whistle') && !has(s, COVER),
			)
			await game.key('ArrowUp')
			await game.key('e', 1000)
			s = await game.state()
			check(
				null,
				'the inn entrance works',
				s.zone === 'FLANNEGANS_TALE_INN',
				s.zone,
			)
		},
	},
	{
		name: 'Hit rates over three real fights',
		covers: ['hits', 'loot'],
		async run(game, check) {
			const lines = []
			for (let i = 1; i <= 3; i++) {
				await atVale(game, { npcs: [GRIM, BRAMLY], hp: 400 })
				await game.key('ArrowRight', 100)
				await game.rand(undefined)
				const end = await game.fight()
				lines.push(...(await game.state()).logs)
				check(null, `fight ${i} is won`, end === 'POST_COMBAT', end)
				await game.key('Enter', 100)
				const { give } = await game.state()
				check(
					'loot',
					`win ${i} gives the leader’s loot`,
					lootOk(give?.items ?? []),
				)
			}
			const rate = (who) => {
				const count = (r) => lines.filter((l) => r.test(l)).length
				const hit = count(new RegExp(`\\] (${who}) (hits|shoots)`))
				const miss = count(new RegExp(`blocks (${who})'s`))
				return (100 * hit) / (hit + miss)
			}
			const starters = rate('Ann|Bea|Cat|Dee')
			const bramly = rate('Bramly Swifthand')
			const rates = `Bramly ${bramly.toFixed()}%, starters ${starters.toFixed()}%`
			console.log(' ', rates)
			check(
				'hits',
				'Bramly is over 10 points ahead',
				bramly > starters + 10,
				rates,
			)
		},
	},
]
