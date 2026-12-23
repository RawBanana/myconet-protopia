import type { MetadataRoute } from 'next'
import { COMMUNITY_NAME } from '@/core/lib/instance'

/** The portal as an app: "Add to Home Screen" on phones, "Install" on computers. iPhones only show notifications then */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/', name: `${COMMUNITY_NAME} Portal`, short_name: COMMUNITY_NAME, start_url: '/dashboard', scope: '/', display: 'standalone',
    background_color: '#f8f9fd', theme_color: '#f8f9fd',
    icons: [
      { src: '/app/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/app/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/app/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
