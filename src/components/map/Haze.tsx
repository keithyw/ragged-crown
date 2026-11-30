import { useEffect, useRef } from 'react'
import { SPRITE_SIZE } from '@/constants'
import { isHazed, type LitSide } from '@/utils'

/** The dithered shadow drawn over a hinted cell, on the sprites' pixel grid. */
export const Haze = ({ sides }: { sides: LitSide[] }) => {
	const canvas = useRef<HTMLCanvasElement>(null)

	useEffect(() => {
		const ctx = canvas.current?.getContext('2d')
		if (!ctx) return
		ctx.clearRect(0, 0, SPRITE_SIZE, SPRITE_SIZE)
		ctx.fillStyle = '#000000'
		for (let y = 0; y < SPRITE_SIZE; y++) {
			for (let x = 0; x < SPRITE_SIZE; x++) {
				if (isHazed(x, y, sides)) ctx.fillRect(x, y, 1, 1)
			}
		}
	}, [sides])

	return (
		<canvas
			ref={canvas}
			width={SPRITE_SIZE}
			height={SPRITE_SIZE}
			className='absolute inset-0 h-full w-full'
			style={{ imageRendering: 'pixelated' }}
		/>
	)
}
