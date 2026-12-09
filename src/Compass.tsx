import brandSvg from './assets/compass-brand.svg?raw'
import heroSvg from './assets/compass-hero.svg?raw'
import markSvg from './assets/compass-mark.svg?raw'

interface Props {
  /** brand: header logo. hero: large empty-state compass. mark: faint watermark. */
  variant?: 'brand' | 'hero' | 'mark'
  size?: number
  spinning?: boolean
}

const SVGS = { brand: brandSvg, hero: heroSvg, mark: markSvg }

/** The WebVoyager compass (black vector). While `spinning` the hero needle swings, searching for a heading. */
export default function Compass({ variant = 'brand', size = 36, spinning = false }: Props) {
  return (
    <span
      className={`compass ${variant}${spinning ? ' spinning' : ''}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: SVGS[variant] }}
    />
  )
}
