import { useGameStore } from '@/store/useGameStore'

export type KeyHandler = (key: string, event: KeyboardEvent) => boolean | void

export class InputManager {
	private activeHandlers: Set<KeyHandler> = new Set()

	public attachListeners(): void {
		window.addEventListener('keydown', this.handleKeyDown)
	}

	public detachListeners(): void {
		window.removeEventListener('keydown', this.handleKeyDown)
	}

	public registerHandler(handler: KeyHandler): () => void {
		this.activeHandlers.add(handler)
		return () => {
			this.activeHandlers.delete(handler)
		}
	}

	private handleKeyDown = (event: KeyboardEvent): void => {
		if (event.repeat) return

		// Ctrl+C opens the command list. No handler sees it, or its `c` would
		// open the character sheet too.
		if (event.ctrlKey && event.key.toLowerCase() === 'c') {
			const { currentScreen, encounter, toggleCommands } =
				useGameStore.getState()
			if (currentScreen === 'WORLD_MAP' && !encounter) toggleCommands()
			return
		}

		// Whatever this key logs is one command, highlighted in the event log.
		useGameStore.getState().startCommand()

		// Run backwards through registered handlers (top of stack/latest first)
		const handlers = Array.from(this.activeHandlers).reverse()
		for (const handler of handlers) {
			const handled = handler(event.key, event)
			if (handled) break
		}
	}
}

export const inputManager = new InputManager()
