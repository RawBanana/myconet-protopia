import Link from 'next/link'
import { Icon } from '@/core/components/v4'
import Lamp from './Lamp'
import { COLOR_LABEL, lit, parts, type Board } from './lib'
import './lights.css'

/** One row for Today and Operations: a light for each part, each one opening its own numbers */
export default function LightsStrip({ board }: { board: Board | null }) {
  if (!board) return null
  const all = parts(lit(board.lights.filter(l => l.is_on), board.today))
  return (
    <nav className="v4-card lgt-strip" aria-label="Traffic lights">
      <ul>
        {all.map(p => <li key={p.key}><Link href={`/lights?part=${p.key}`} prefetch={false} title={`${p.name}: ${COLOR_LABEL[p.color]}`}><Lamp color={p.color} size={24} /><span>{p.name}</span></Link></li>)}
      </ul>
      <Link href="/lights" prefetch={false} className="lgt-strip__all">Traffic lights <Icon name="right" size={16} /></Link>
    </nav>
  )
}
