'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/core/lib/supabase/client'
import { fit } from '@/modules/m19-map/lib/finds'
import { endingFor, kindOf, MAX_BYTES, MIME, sizeWords, titleFrom } from './assets'

const BUCKET = 'marketing'
const HOUR = 3600

/** Addresses for the private files, kept while the page is open, so a picture seen once comes from the browser's own store */
const known = new Map<string, { url: string; until: number }>()
const fresh = (p: string) => { const k = known.get(p); return k && k.until > Date.now() ? k.url : null }

export function useSigned(paths: string[]): (path: string | null) => string | null {
  const [, seen] = useState(0)
  const need = paths.filter(p => !fresh(p)).join('\n')
  useEffect(() => {
    if (!need) return
    let off = false
    void createClient().storage.from(BUCKET).createSignedUrls(need.split('\n'), 6 * HOUR).then(({ data }) => {
      for (const d of data ?? []) if (d.path && d.signedUrl) known.set(d.path, { url: d.signedUrl, until: Date.now() + 5 * HOUR * 1000 })
      if (!off) seen(n => n + 1)
    })
    return () => { off = true }
  }, [need])
  return path => (path ? fresh(path) : null)
}

export async function downloadAddress(path: string, name: string): Promise<string | null> {
  const ending = path.slice(path.lastIndexOf('.'))
  const { data } = await createClient().storage.from(BUCKET).createSignedUrl(path, 60, { download: `${name.replace(/[^\p{L}\p{N} ._-]+/gu, '').trim() || 'file'}${ending}` })
  return data?.signedUrl ?? null
}

type Drawn = { canvas: HTMLCanvasElement; w: number; h: number }
function draw(from: CanvasImageSource, w: number, h: number, max: number, ground?: string): Drawn | null {
  const to = fit(w, h, max)
  const canvas = document.createElement('canvas')
  canvas.width = to.w; canvas.height = to.h
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  if (ground) { ctx.fillStyle = ground; ctx.fillRect(0, 0, to.w, to.h) }
  ctx.drawImage(from, 0, 0, to.w, to.h)
  return { canvas, w: to.w, h: to.h }
}
const jpeg = (c: HTMLCanvasElement, q: number) => new Promise<Blob | null>(done => c.toBlob(done, 'image/jpeg', q))

async function picture(url: string): Promise<HTMLImageElement | null> {
  const img = new Image()
  img.src = url
  try { await img.decode(); return img } catch { return null }
}
/** A moment from the clip, or nothing when the browser can't play it */
function frame(url: string): Promise<HTMLVideoElement | null> {
  return new Promise(done => {
    const v = document.createElement('video')
    const end = (x: HTMLVideoElement | null) => { clearTimeout(timer); done(x) }
    const timer = setTimeout(() => end(null), 8000)
    v.muted = true; v.playsInline = true; v.preload = 'auto'
    v.onloadeddata = () => { v.currentTime = Math.min(1, (v.duration || 0) / 2) }
    v.onseeked = () => end(v)
    v.onerror = () => end(null)
    v.src = url
  })
}

type NewRow = {
  folder_id: string; name: string; path: string; small_path: string | null; bytes: number
  width: number | null; height: number | null; reason: string | null; uses: string[]
}

/**
 * Stores one file and a little picture for the list, and answers with its row for addRows(), or with what went wrong. A
 * photo is drawn again as a JPEG, which turns an iPhone's format into one everybody can open and drops where it was
 * taken; designs (PNG, SVG, PDF) stay as they are.
 */
export async function addFile(file: File, folder: string, userId: string, about: { reason: string | null; uses: string[] }): Promise<NewRow | string> {
  let type = file.type || MIME[file.name.split('.').pop()?.toLowerCase() ?? ''] || ''
  let body: Blob = file, w: number | null = null, h: number | null = null, small: Blob | null = null
  const url = URL.createObjectURL(file)
  try {
    if (type.startsWith('image/') || /\.(heic|heif)$/i.test(file.name)) {
      const img = await picture(url)
      if (!img) return 'This picture couldn’t be opened. Save it as JPG or PNG first.'
      w = img.naturalWidth || null; h = img.naturalHeight || null
      if (type === 'image/jpeg' || !endingFor(type)) {
        const full = draw(img, img.naturalWidth, img.naturalHeight, 4096)
        const redrawn = full && await jpeg(full.canvas, 0.92)
        if (!full || !redrawn) return 'This picture couldn’t be opened. Save it as JPG or PNG first.'
        body = redrawn; w = full.w; h = full.h; type = 'image/jpeg'
      }
      const s = draw(img, img.naturalWidth || 480, img.naturalHeight || 480, 480, '#fff')
      small = s && await jpeg(s.canvas, 0.8)
    } else if (type.startsWith('video/')) {
      const v = await frame(url)
      if (v?.videoWidth) {
        w = v.videoWidth; h = v.videoHeight
        const s = draw(v, w, h, 480)
        small = s && await jpeg(s.canvas, 0.8)
      }
    }
  } finally { URL.revokeObjectURL(url) }

  const ending = endingFor(type)
  if (!ending) return 'Only pictures, PDFs and MP4 or MOV clips.'
  if (body.size > MAX_BYTES) return `${sizeWords(body.size)} is too big: ${sizeWords(MAX_BYTES)} at most.`

  const db = createClient(), id = crypto.randomUUID(), path = `${userId}/${id}.${ending}`, smallPath = small ? `${userId}/${id}-small.jpg` : null
  const up = await db.storage.from(BUCKET).upload(path, body, { contentType: type, cacheControl: '31536000' })
  if (up.error) return 'It didn’t arrive. Try again; if it keeps failing, the space for files may be full.'
  if (small && smallPath) {
    const s = await db.storage.from(BUCKET).upload(smallPath, small, { contentType: 'image/jpeg', cacheControl: '31536000' })
    if (s.error) { await db.storage.from(BUCKET).remove([path]); return 'It didn’t arrive. Try again.' }
  }
  return { folder_id: folder, name: titleFrom(file.name), path, small_path: smallPath, bytes: body.size, width: w, height: h, ...about }
}

/**
 * The rows of everything just stored, in one go: each separate save makes every open page of the portal read itself again,
 * and one per file slowed the portal for everybody (29 Dec 2026). When it's refused, the files go too.
 */
export async function addRows(rows: NewRow[]): Promise<string | null> {
  if (!rows.length) return null
  const db = createClient()
  const { error } = await db.from('marketing_assets').insert(rows)
  if (!error) return null
  // The answer can get lost after they were saved; one in means all are
  const { data: there } = await db.from('marketing_assets').select('id').eq('path', rows[0].path).maybeSingle()
  if (there) return null
  await db.storage.from(BUCKET).remove(rows.flatMap(r => (r.small_path ? [r.path, r.small_path] : [r.path])))
  return error.message
}

export async function removeFiles(a: { path: string; small_path: string | null }) {
  await createClient().storage.from(BUCKET).remove(a.small_path ? [a.path, a.small_path] : [a.path])
}

export const ACCEPT = 'image/*,.heic,.heif,.svg,application/pdf,video/mp4,video/quicktime'
/** What stands in a tile when there is no little picture */
export const tileIcon = (path: string) => kindOf(path) === 'pdf' ? 'file' as const : 'image' as const
