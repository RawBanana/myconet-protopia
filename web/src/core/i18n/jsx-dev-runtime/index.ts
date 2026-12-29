/** jsx-runtime for `next dev` */
import * as React from 'react/jsx-dev-runtime'
import { translated } from '../props'

type JsxDEV = (type: unknown, props: Record<string, unknown>, key: unknown, isStatic: boolean, source?: unknown, self?: unknown) => unknown
const plain = (React as unknown as { jsxDEV: JsxDEV }).jsxDEV

export type { JSX } from 'react'
export const Fragment = (React as unknown as { Fragment: typeof import('react').Fragment }).Fragment
export const jsxDEV: JsxDEV = (type, props, key, isStatic, source, self) => plain(type, translated(type, props), key, isStatic, source, self)
