import type { ReactNode } from 'react'

/**
 * A role's, responsibility's or guide's text: the markdown people write in the second brain, as React elements
 * only (never HTML, so nothing in a note can run on the page). Headings, paragraphs, bullet and numbered lists,
 * checklists (- [ ] / - [x]), quotes, simple tables, **bold**, _italic_, `code`, and links: web links open in a
 * new tab, phone numbers (+506 0000 0000) call, and links to other notes ([text](sops/x.md), [[x]] or [[x|text]]) open that note in the portal.
 */
export default function GuideText({ text, linkTo }: { text: string; linkTo?: (target: string) => string | null }) {
  const blocks: ReactNode[] = []
  const lines = text.replace(/\r/g, '').split('\n')
  let i = 0
  const key = () => blocks.length

  while (i < lines.length) {
    const line = lines[i]
    const t = line.trim()
    if (!t || /^<!--.*-->$/.test(t)) { i++; continue }
    // HTML comments over several lines (the portal's own markers) are skipped
    if (t.startsWith('<!--')) { while (i < lines.length && !lines[i].includes('-->')) i++; i++; continue }

    const h = t.match(/^(#{1,6})\s+(.*)$/)
    if (h) {
      const level = Math.min(Math.max(h[1].length, 2), 4)
      const Tag = (`h${level}`) as 'h2' | 'h3' | 'h4'
      blocks.push(<Tag key={key()} className={`gt-h gt-h${level}`}>{inline(h[2], linkTo)}</Tag>)
      i++; continue
    }
    if (/^(-{3,}|\*{3,})$/.test(t)) { blocks.push(<hr key={key()} className="gt-hr" />); i++; continue }

    if (t.startsWith('>')) {
      const q: string[] = []
      while (i < lines.length && lines[i].trim().startsWith('>')) q.push(lines[i++].trim().replace(/^>\s?/, ''))
      blocks.push(<blockquote key={key()} className="gt-quote">{q.map((x, j) => <p key={j}>{inline(x, linkTo)}</p>)}</blockquote>)
      continue
    }

    if (t.startsWith('|') && i + 1 < lines.length && /^\|?\s*:?-{2,}/.test(lines[i + 1].trim())) {
      const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim())
      const head = cells(t)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(cells(lines[i++]))
      blocks.push(
        <div key={key()} className="gt-table"><table>
          <thead><tr>{head.map((c, j) => <th key={j}>{inline(c, linkTo)}</th>)}</tr></thead>
          <tbody>{rows.map((r, j) => <tr key={j}>{head.map((_, k) => <td key={k}>{inline(r[k] ?? '', linkTo)}</td>)}</tr>)}</tbody>
        </table></div>,
      )
      continue
    }

    const item = (l: string) => l.match(/^(\s*)([-*•]|\d+[.)])\s+(.*)$/)
    if (item(line)) {
      const ordered = /\d/.test(item(line)![2])
      const items: { depth: number; text: string; check: null | boolean }[] = []
      while (i < lines.length && item(lines[i])) {
        const m = item(lines[i])!
        const c = m[3].match(/^\[( |x|X)\]\s*(.*)$/)
        items.push({ depth: Math.min(Math.floor(m[1].replace(/\t/g, '  ').length / 2), 3), text: c ? c[2] : m[3], check: c ? c[1] !== ' ' : null })
        i++
      }
      const List = ordered ? 'ol' : 'ul'
      const checklist = items.every(x => x.check !== null)
      blocks.push(
        <List key={key()} className={`gt-list${checklist ? ' gt-list--check' : ''}`}>
          {items.map((x, j) => (
            <li key={j} style={x.depth ? { marginLeft: x.depth * 18 } : undefined} className={x.check !== null ? 'gt-check' : undefined}>
              {x.check !== null && <span className={`gt-box${x.check ? ' gt-box--on' : ''}`} aria-label={x.check ? 'done' : 'to do'} />}
              <span>{x.text ? inline(x.text, linkTo) : <span className="gt-blank">…</span>}</span>
            </li>
          ))}
        </List>,
      )
      continue
    }

    const para: string[] = []
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|>|\||(\s*)([-*•]|\d+[.)])\s)/.test(lines[i].trim())) para.push(lines[i++].trim())
    if (!para.length) { para.push(t); i++ }
    blocks.push(<p key={key()} className="gt-p">{inline(para.join(' '), linkTo)}</p>)
  }
  return <div className="gt">{blocks}</div>
}

function inline(text: string, linkTo?: (target: string) => string | null): ReactNode[] {
  const out: ReactNode[] = []
  const re = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]|\[([^\]]+)\]\((<[^>]+>|[^)\s]+)\)|\*\*(.+?)\*\*|`([^`]+)`|(?<![\w*])[_*]([^_*]+)[_*](?![\w*])|(?<![\w/])\+\d[\d ]{7,16}\d(?!\d)/g
  let last = 0, k = 0
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push(text.slice(last, m.index))
    if (m[1] !== undefined) {
      const href = linkTo?.(m[1].trim()) ?? null
      // [[dinner-check-in]] reads "Dinner check in"
      const file = m[1].split('/').pop()!.replace(/\.md$/, '').replace(/[-_]+/g, ' ').trim()
      const label = m[2] ?? (file.charAt(0).toUpperCase() + file.slice(1))
      out.push(href ? <a key={k++} href={href} className="gt-a">{label}</a> : label)
    } else if (m[3] !== undefined) {
      const raw = m[4].replace(/^<|>$/g, '')
      const web = /^https?:\/\//i.test(raw) ? raw : null
      const href = web ?? (raw.startsWith('/') && !raw.startsWith('//') ? raw : linkTo?.(decodeURI(raw)) ?? null)
      out.push(href ? <a key={k++} href={href} className="gt-a" {...(web ? { target: '_blank', rel: 'noreferrer' } : {})}>{m[3]}</a> : m[3])
    } else if (m[5] !== undefined) out.push(<strong key={k++}>{/^\+\d[\d ]{7,16}\d$/.test(m[5]) ? inline(m[5]) : m[5]}</strong>)
    else if (m[6] !== undefined) out.push(<code key={k++} className="gt-code">{m[6]}</code>)
    else if (m[7] !== undefined) out.push(<em key={k++}>{m[7]}</em>)
    else out.push(<a key={k++} href={`tel:${m[0].replace(/ /g, '')}`} className="gt-a">{m[0]}</a>)
    last = m.index! + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}
