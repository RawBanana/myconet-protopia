import { COLOR_LABEL, type Color } from './lib'

/** A small traffic light: which lamp is lit says it as well as the colour does. `quiet` when words beside it already say it */
export default function Lamp({ color, size = 28, quiet }: { color: Color; size?: number; quiet?: boolean }) {
  const lamps: [Color, number][] = [['red', 6.5], ['amber', 15], ['green', 23.5]]
  return (
    <svg className={`lgt-lamp lgt-lamp--${color}`} viewBox="0 0 14 30" height={size} width={(size * 14) / 30} role={quiet ? undefined : 'img'} aria-label={quiet ? undefined : COLOR_LABEL[color]} aria-hidden={quiet || undefined}>
      <rect className="lgt-lamp__box" width="14" height="30" rx="7" />
      {lamps.map(([c, y]) => <circle key={c} cx="7" cy={y} r={c === color ? 4 : 2.6} className={c === color ? `is-${c}` : 'is-dark'} />)}
    </svg>
  )
}
