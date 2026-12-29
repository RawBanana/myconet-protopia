/** What every .tsx file's JSX compiles to (tsconfig › jsxImportSource): React's own, with the text translated first */
import * as React from 'react/jsx-runtime'
import { translated } from '../props'

export type { JSX } from 'react'
export const Fragment = React.Fragment
export const jsx: typeof React.jsx = (type, props, key) => React.jsx(type, translated(type, props as Record<string, unknown>), key)
export const jsxs: typeof React.jsxs = (type, props, key) => React.jsxs(type, translated(type, props as Record<string, unknown>), key)
