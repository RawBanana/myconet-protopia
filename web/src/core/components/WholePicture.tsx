import type { ImgHTMLAttributes } from 'react'
import { sizedPhoto } from '@/core/lib/whole-picture'

/**
 * A photo that shows only when it has completely loaded (lib/whole-picture.ts). Its box must have its own size and a
 * plain colour. `sizes` says how wide it is shown, so a phone loads a small copy. `cover` fills the box, behind its text.
 */
export function WholePicture({ src, cover = false, className, alt = '', ...rest }: Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'srcSet'> & {
  src: string; sizes: string; cover?: boolean
}) {
  // suppressHydrationWarning: the script may have marked it as shown before React arrives
  return <img {...rest} {...sizedPhoto(src)} alt={alt} data-whole="" suppressHydrationWarning
    className={[cover && 'whole-cover', className].filter(Boolean).join(' ') || undefined} />
}
