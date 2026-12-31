// pnpm scenario combat-48
// Runs one card's scenarios and reports its acceptance criteria ([Infra 25]).
//
// A card file exports:
//   card       its number, "Combat 48"
//   criteria   { key: the criterion's own wording }
//   manual     criteria and other things only the owner can judge
//   scenarios  [{ name, covers: [keys], run(game, check) }]
// check(key, label, ok, note) records a result; a null key is an extra check
// that belongs to no criterion.
import { existsSync, readdirSync } from 'node:fs'
import { launch, preflight } from './helpers.mjs'

const name = process.argv[2]
const file = new URL(`./${name}.mjs`, import.meta.url)
if (!name || !existsSync(file)) {
	const cards = readdirSync(new URL('.', import.meta.url))
		.filter((f) => !['run.mjs', 'helpers.mjs'].includes(f))
		.map((f) => f.replace('.mjs', ''))
	console.log(`Usage: pnpm scenario <card>. Cards: ${cards.join(', ')}`)
	process.exit(1)
}

const { card, criteria, manual, scenarios } = await import(file)
await preflight()
const game = await launch(name)
const results = []

for (const { name: title, covers, run } of scenarios) {
	console.log(`\n== ${title}`)
	const check = (key, label, ok, note = '') => {
		if (key && !criteria[key]) throw new Error(`No criterion "${key}"`)
		results.push({ key, label, ok: Boolean(ok) })
		console.log(ok ? '  pass' : '  FAIL', label, ok ? '' : note)
	}
	try {
		await run(game, check)
	} catch (error) {
		// Whatever it didn't get to check counts as failed.
		for (const key of covers.length ? covers : [null])
			check(key, `"${title}" stopped`, false, error.message)
		await game.shot(`error ${title}`).catch(() => {})
		const logs = await game.state().then(
			(s) => s.logs.slice(0, 8),
			() => [],
		)
		console.log('  last messages:', logs)
	}
}
game.close()

console.log(`\n# [${card}]`)
let failed = false
for (const [key, wording] of Object.entries(criteria)) {
	const mine = results.filter((r) => r.key === key)
	const verdict = !mine.length
		? 'NOT RUN'
		: mine.every((r) => r.ok)
			? 'PASS'
			: 'FAIL'
	if (verdict !== 'PASS') failed = true
	console.log(`${verdict}  ${wording}`)
	for (const r of mine.filter((r) => !r.ok)) console.log(`      - ${r.label}`)
}

const extras = results.filter((r) => !r.key)
const bad = extras.filter((r) => !r.ok)
console.log(`\nOther checks: ${extras.length - bad.length}/${extras.length}`)
for (const r of bad) console.log(`      - ${r.label}`)

console.log('\nFor you to check:')
for (const line of manual) console.log(`  - ${line}`)

if (game.errors.length)
	console.log('\nPage errors:', [...new Set(game.errors)].slice(0, 5))
if (game.blocked.length) console.log('\nBlocked writes:', game.blocked)
console.log(`\nScreenshots: ${game.dir}/shots`)

process.exit(
	failed || bad.length || game.errors.length || game.blocked.length ? 1 : 0,
)
