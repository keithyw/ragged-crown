// The shared parts of the card scenarios ([Infra 25]): a headless Chromium that
// plays the sandbox game, starting saves, the game's state and forced dice.
//
// Limits: the browser has its own storage, so the owner's characters and saves
// are never touched, and anything but a read of the APIs is blocked, so nothing
// is written to the sandbox data.
import { spawn } from 'node:child_process'
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const GAME_URL = 'http://localhost:5174'
const API_URL = 'http://localhost:8081'
/** A roll that never starts a random encounter. */
export const NO_ENCOUNTERS = 0.98

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export async function until(f, ms = 15000) {
	const end = Date.now() + ms
	while (Date.now() < end) {
		if (await f().catch(() => false)) return
		await sleep(100)
	}
	throw new Error('timed out: ' + f)
}

/** Reads a sandbox collection, for checks on content. */
export const api = (collection) =>
	fetch(`${API_URL}/collection/${collection}`).then((r) => r.json())

export async function preflight() {
	for (const [what, url, how] of [
		['sandbox API', `${API_URL}/collection/npcs`, 'make sandbox-up (tools)'],
		['sandbox game', GAME_URL, 'pnpm dev:sandbox (game)'],
	]) {
		const ok = await fetch(url).then(
			(r) => r.ok,
			() => false,
		)
		if (!ok) throw new Error(`The ${what} isn't up. Start it: ${how}`)
	}
}

// Playwright's download, used directly: Playwright itself isn't installed.
function findBrowser() {
	const cache = join(homedir(), 'Library/Caches/ms-playwright')
	const names = ['headless_shell', 'chrome-headless-shell']
	for (const dir of readdirSync(cache).sort().reverse()) {
		if (!dir.startsWith('chromium_headless_shell')) continue
		const found = readdirSync(join(cache, dir), {
			recursive: true,
			withFileTypes: true,
		}).find((f) => f.isFile() && names.includes(f.name))
		if (found) return join(found.parentPath, found.name)
	}
	throw new Error(`No headless Chromium under ${cache}`)
}

/** Today's scratch folder for a card: the browser profile and screenshots. */
function scratchDir(name) {
	const day = new Date().toLocaleDateString('en-CA') // YYYY-MM-DD, local
	const root = fileURLToPath(new URL('../.sandbox/', import.meta.url))
	const dir = join(root, day, 'scenarios', name)
	mkdirSync(join(dir, 'shots'), { recursive: true })
	return dir
}

// The running game's own store, found by the URL Vite loaded it from.
const STORE = `const {useGameStore}=await import(performance.getEntriesByType('resource').map(r=>r.name).find(n=>n.includes('/src/store/useGameStore.ts')));`

const KEY_CODES = {
	ArrowUp: 38,
	ArrowDown: 40,
	ArrowLeft: 37,
	ArrowRight: 39,
	Enter: 13,
	Escape: 27,
	' ': 32,
}

export async function launch(name) {
	const dir = scratchDir(name)
	const chrome = spawn(findBrowser(), [
		'--remote-debugging-port=0',
		`--user-data-dir=${join(dir, 'profile')}`,
		'--window-size=1400,1000',
	])
	const wsUrl = await new Promise((resolve, reject) => {
		chrome.stderr.on('data', (d) => {
			const found = String(d).match(/ws:\/\/\S+/)
			if (found) resolve(found[0])
		})
		chrome.on('exit', () =>
			reject(new Error('The browser quit. Is another run still going?')),
		)
	})
	const ws = new WebSocket(wsUrl)
	await new Promise((r) => (ws.onopen = r))

	let id = 0
	let session
	const pending = new Map()
	const errors = []
	const blocked = []
	const send = (method, params = {}) =>
		new Promise((resolve, reject) => {
			pending.set(++id, { resolve, reject })
			ws.send(JSON.stringify({ id, method, params, sessionId: session }))
		})

	ws.onmessage = ({ data }) => {
		const m = JSON.parse(data)
		if (m.id) {
			const p = pending.get(m.id)
			pending.delete(m.id)
			if (m.error) p.reject(new Error(m.error.message))
			else p.resolve(m.result)
			return
		}
		if (m.method === 'Runtime.exceptionThrown') {
			const d = m.params.exceptionDetails
			errors.push(d.exception?.description ?? d.text)
		}
		if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
			const text = m.params.args.map((a) => a.value ?? a.description)
			errors.push(text.join(' ').slice(0, 400))
		}
		if (m.method === 'Fetch.requestPaused') {
			const { requestId, request } = m.params
			if (['GET', 'OPTIONS', 'HEAD'].includes(request.method))
				void send('Fetch.continueRequest', { requestId })
			else {
				blocked.push(`${request.method} ${request.url}`)
				void send('Fetch.failRequest', {
					requestId,
					errorReason: 'BlockedByClient',
				})
			}
		}
	}

	const { targetId } = await send('Target.createTarget', {
		url: 'about:blank',
	})
	session = (await send('Target.attachToTarget', { targetId, flatten: true }))
		.sessionId
	await send('Page.enable')
	await send('Runtime.enable')
	await send('Fetch.enable', { patterns: [{ urlPattern: '*:808*' }] })
	// window.__rand: undefined = real dice, a number = every roll.
	await send('Page.addScriptToEvaluateOnNewDocument', {
		source: 'const r=Math.random;Math.random=()=>window.__rand??r()',
	})

	/** Runs code in the page; it may await and return a value. */
	const js = async (code) => {
		const r = await send('Runtime.evaluate', {
			expression: `(async()=>{${code}})()`,
			awaitPromise: true,
			returnByValue: true,
		})
		if (r.exceptionDetails)
			throw new Error(
				r.exceptionDetails.exception?.description ?? 'eval failed',
			)
		return r.result.value
	}

	const key = async (k, wait = 60) => {
		const event = {
			key: k,
			windowsVirtualKeyCode: KEY_CODES[k] ?? k.toUpperCase().charCodeAt(0),
			...(k === 'Enter' && { text: '\r' }),
		}
		await send('Input.dispatchKeyEvent', { type: 'keyDown', ...event })
		await send('Input.dispatchKeyEvent', { type: 'keyUp', ...event })
		await sleep(wait)
	}

	const keys = async (...ks) => {
		for (const k of ks) await key(k)
	}

	const rand = (v) => js(`window.__rand=${v}`)

	const state = () =>
		js(`${STORE}const s=useGameStore.getState();return {
			screen:s.currentScreen,zone:s.currentZone?.id,pos:s.playerPosition,
			flags:s.globalFlags,phase:s.encounter&&s.combatPhase,
			combat:s.combatPhase,subPhase:s.subPhase,
			groups:s.encounter?.groups.map(g=>[g.name,g.monsters.length,g.distance]),
			logs:s.logs,give:s.givePool,placements:s.runtimePlacements,
			party:s.party.map(p=>({name:p.name,xp:p.xp,hp:p.hp.current}))}`)

	const open = async () => {
		await send('Page.navigate', { url: GAME_URL })
		await until(() =>
			js(`return document.body?.innerText.includes('PRESS ENTER')`),
		)
	}

	/** Loads the first saved game through the menus. */
	const load = async () => {
		const screen = async () => (await state()).screen
		await until(async () => {
			if ((await screen()) === 'INTRO') await key('Enter', 200)
			return (await screen()) === 'MAIN_MENU'
		})
		await until(async () => {
			if ((await screen()) === 'MAIN_MENU') await key('6', 200)
			return (await screen()) === 'LOAD_GAME'
		})
		await key('Enter')
		await until(async () => (await screen()) === 'WORLD_MAP')
		await rand(NO_ENCOUNTERS)
	}

	/**
	 * Starts a game from a made-up save: four level 0 characters with iron
	 * daggers, plus the NPCs given by _id.
	 * zones: runtime changes by zone _id, e.g. { removed: [uid] }.
	 */
	const start = async ({
		zone,
		pos,
		npcs = [],
		flags = {},
		zones = {},
		hp = 6,
	}) => {
		await open()
		const save = { zone, pos, npcs, flags, zones, hp }
		await js(`
			const {zone,pos,npcs:ids,flags,zones,hp}=${JSON.stringify(save)};
			const {npcCharacter}=await import('/src/utils/recruits.ts');
			const {GAME_VERSION}=await import('/src/constants/version.ts');
			const api=(c)=>fetch('${API_URL}/collection/'+c).then(r=>r.json());
			const [npcs,items]=await Promise.all([api('npcs'),api('items')]);
			const byId=new Map(items.map(i=>[i._id,i]));
			const dagger=items.find(i=>i.id==='DAGGER')._id;
			const kid=(name,i)=>({id:'t'+i,name,gender:'female',raceId:'HUMAN',xp:-500,
				isStartingCharacter:true,age:16,hp:{current:6,max:6},sp:{current:0,max:0},
				attributes:{strength:12,dexterity:12,intelligence:10,wisdom:10,
					personality:10,speed:12,constitution:12},
				order:i,statuses:[],equipment:{hand1:'d'+i},
				inventory:[{uid:'d'+i,itemId:dagger,
					qualifiers:{quality:'normal',material:'iron'}}]});
			const party=[...['Ann','Bea','Cat','Dee'].map(kid),
				...ids.map((id,i)=>({...npcCharacter(id,npcs.find(n=>n._id===id),byId),order:4+i}))];
			if(hp>6)for(const p of party)p.hp={current:hp,max:hp};
			const changes=Object.fromEntries(Object.entries(zones).map(([id,z])=>
				[id,{removed:[],placed:[],altLook:[],...z}]));
			// This browser's own storage, not the owner's.
			localStorage.clear();
			localStorage.setItem('crpg_saved_games_v2',JSON.stringify([{
				version:GAME_VERSION,title:'scenario',savedAt:Date.now(),
				currentZoneId:zone,playerPosition:pos,entryStack:[],zones:changes,
				zoneFlags:{},globalFlags:{partyPoints:6,...flags},interactionRuns:{},
				beatenEncounters:{},merchantRuntimes:{},heardRumors:{},minutes:600,
				party,innRosters:{}}]))`)
		await load()
	}

	/** Reloads the page and loads the save again. */
	const reload = async () => {
		await open()
		await load()
	}

	/** Attacks with everyone until the fight ends; returns how it ended. */
	const fight = async (rounds = 60) => {
		await key('f')
		for (let i = 0; i < rounds * 20; i++) {
			const { combat, phase, subPhase } = await state()
			if (!phase || combat === 'POST_COMBAT' || combat === 'GAME_OVER')
				return combat
			if (combat === 'PLANNING')
				await key(subPhase === 'TARGET_SELECT' ? 'Enter' : 'a', 5)
			else await key('Enter', 5)
		}
		return 'too long'
	}

	const shot = async (file) => {
		const { data } = await send('Page.captureScreenshot')
		writeFileSync(
			join(dir, 'shots', `${file}.png`),
			Buffer.from(data, 'base64'),
		)
	}

	return {
		dir,
		errors,
		blocked,
		js,
		key,
		keys,
		rand,
		state,
		start,
		reload,
		fight,
		shot,
		store: (code) => js(STORE + code),
		text: () => js('return document.body.innerText'),
		close: () => {
			ws.close()
			chrome.kill()
		},
	}
}
