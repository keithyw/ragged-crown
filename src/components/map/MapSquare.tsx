import type { BaseDef } from '@shared/types'
import { SHAPES, SURFACES, TEXT } from '@/constants'
import { cn, type LitSide } from '@/utils'
import { Haze } from '@/components/map/Haze'
import { SpriteCanvas } from '@/components/map/SpriteCanvas'
import { useContentStore } from '@/store/useContentStore'

type Appearance = Pick<BaseDef, 'name' | 'glyph' | 'spriteId'>

interface MapSquareProps {
	isPlayer: boolean
	/** Out of sight, or out of the light. */
	isHidden?: boolean
	/** A hidden cell at the edge of the light, to be hinted at. */
	haze?: LitSide[]
	terrain?: Appearance
	/** The top of the cell's stack. */
	top?: Appearance
}

/** A def's sprite if it has one that exists, otherwise its glyph. */
export const Layer = ({ def }: { def: Appearance }) => {
	const sprite = useContentStore((s) => s.sprites.get(def.spriteId ?? ''))
	return sprite ? (
		<SpriteCanvas sprite={sprite} className='h-full w-full' />
	) : (
		<div
			className={cn(
				'flex h-full w-full items-center justify-center',
				def.glyph.color,
				def.glyph.bg,
			)}
		>
			{def.glyph.symbol}
		</div>
	)
}

export const MapSquare = ({
	isPlayer,
	isHidden,
	haze,
	terrain,
	top,
}: MapSquareProps) => {
	const hasTopSprite = useContentStore(
		(s) => !!top?.spriteId && s.sprites.has(top.spriteId),
	)
	const baseSquare = cn(
		'relative w-full h-full select-none overflow-hidden',
		SHAPES.square,
		TEXT.monoBadge,
	)
	// A hidden cell gives nothing away on hover, hinted at or not.
	const title = isHidden ? undefined : (top ?? terrain)?.name
	const shadow = isHidden && haze ? <Haze sides={haze} /> : null

	if (isPlayer) {
		return (
			<div className={cn(baseSquare, SURFACES.tileActive)} title={title}>
				@
			</div>
		)
	}

	if (isHidden && !haze) {
		return <div className={cn(baseSquare, 'bg-black')} />
	}

	// A top glyph covers the cell (DATA-MODEL 2.1). A top sprite is drawn over
	// the terrain, so its transparent pixels show the ground.
	if (top && !hasTopSprite) {
		return (
			<div className={baseSquare} title={title}>
				<Layer def={top} />
				{shadow}
			</div>
		)
	}

	return (
		<div className={cn(baseSquare, SURFACES.tileDefault)} title={title}>
			{terrain && <Layer def={terrain} />}
			{top && (
				<div className='absolute inset-0'>
					<Layer def={top} />
				</div>
			)}
			{shadow}
		</div>
	)
}
