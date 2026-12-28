/** Shared by the sections of Admin › WhatsApp › Team */
export const card = { border: '1px solid var(--rule)', borderRadius: 12, background: 'var(--surface)', padding: '16px 18px', marginBottom: 16 } as const
export const h2 = { margin: '0 0 4px', fontSize: 17, fontWeight: 700, color: 'var(--ink)' } as const
export const p = { margin: '0 0 10px', fontSize: 13, lineHeight: 1.55, color: 'var(--ink-2, var(--ink))' } as const
export const hint = { ...p, fontSize: 12, color: 'var(--ink-3)' } as const
export const field = { padding: '7px 9px', borderRadius: 8, border: '1px solid var(--rule)', background: 'var(--bg, var(--surface))', color: 'var(--ink)', fontSize: 13, fontFamily: 'inherit' } as const
export const label = { display: 'block', fontSize: 11.5, fontWeight: 600, color: 'var(--ink-3)', margin: '10px 0 3px', textTransform: 'uppercase', letterSpacing: 0.3 } as const
export const btn = (primary = false) => ({ padding: '6px 13px', borderRadius: 999, border: primary ? '1px solid #16a34a' : '1px solid var(--rule)', background: primary ? '#16a34a' : 'var(--surface)', color: primary ? '#fff' : 'var(--ink)', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }) as const
export const small = { ...btn(), padding: '3px 9px', fontSize: 12 } as const
export const bad = { ...p, color: 'var(--rv-bad, #b91c1c)' } as const
export const row = { border: '1px solid var(--rule)', borderRadius: 10, padding: 10, marginBottom: 8, background: 'var(--bg, var(--surface))' } as const
