'use client'
import { useLayoutEffect, type RefObject } from 'react'
import { Icon, type IconName } from '@/core/components/v4'
import { colorForId, initialForName } from '@/core/lib/format'
import type { Person } from './lib'

/** Three dots that move: someone is typing, a message is on its way, the assistant is thinking */
export const Dots = ({ label }: { label?: string }) => (
  <span className="chat-dots" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}><i /><i /><i /></span>
)

/** The round mark in front of a chat */
export const Tile = ({ icon, ai }: { icon: IconName; ai?: boolean }) => (
  <span className={`chat-tile${ai ? ' chat-tile--ai' : ''}`} aria-hidden="true"><Icon name={icon} size={20} /></span>
)

/** Someone's photo, or their first letter */
export function Face({ id, name, avatar }: Person) {
  return avatar ? <img className="chat-av" src={avatar} alt="" loading="lazy" decoding="async" />
    : <span className="chat-av" style={{ background: colorForId(id) }} aria-hidden="true">{initialForName(name)}</span>
}

/** A text box as high as what's in it, up to seven lines */
export function useGrow(box: RefObject<HTMLTextAreaElement | null>, text: string) {
  useLayoutEffect(() => { if (box.current) fit(box.current) }, [box, text])
}
function fit(el: HTMLTextAreaElement) {
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, 160)}px`
}
