'use client'

import Link from 'next/link'
import { Button, Icon } from '@/core/components/v4'
import { useTieCall } from './call'
import { dayQuestionLine, type DayQuestion } from './ties'
import './ties.css'

/** "Has Ada arrived?", "Has Ada left?": lines for Today's "Needs the team", from someone's arrival day and last day until
 *  the team answers (Roux, 1 Jan 2027). One tap, with Undo for an hour; only "didn't come" asks first, because it gives the
 *  bed away. Agreed dates and prices stay as they are: another day is set on their stay, which their name opens */
export default function DayQuestions({ rows, today }: { rows: DayQuestion[]; today: string }) {
  const { call, busy, error } = useTieCall()
  const answer = (q: DayQuestion, a: string) => void call(q.stay, 'day_answer', { p_stay: q.stay, p_answer: a })
  return (
    <>
      {rows.map(q => {
        const stay = <Link href={`/admin/stays/${q.stay}`} prefetch={false} translate="no">{q.names}</Link>
        return (
          <li key={`${q.stay}-${q.kind}`} className={q.done ? undefined : 'tie-ask'}>
            <Icon name={q.done ? 'check' : q.kind === 'in' ? 'home' : 'right'} size={20} className="tie-icon" />
            <span className="tie-main">
              {q.done === 'arrived' ? <b>{stay} {q.many ? 'have arrived' : 'has arrived'}</b>
                : q.done === 'left' ? <b>{stay} {q.many ? 'have left' : 'has left'}</b>
                  : q.kind === 'in' ? <b>{q.many ? 'Have' : 'Has'} {stay} arrived?</b>
                    : <b>{q.many ? 'Have' : 'Has'} {stay} left?</b>}
              {!q.done && <small>{dayQuestionLine(q, today)}</small>}
              {error(q.stay) && <small className="tie-error" role="alert">{error(q.stay)}</small>}
            </span>
            <span className="tie-acts">
              {q.done
                ? <Button variant="quiet" size="sm" disabled={busy(q.stay)} aria-label={q.done === 'left' ? `Undo: ${q.names} left` : `Undo: ${q.names} arrived`} onClick={() => answer(q, 'undo')}>Undo</Button>
                : <>
                  {q.kind === 'in'
                    ? <Button variant="secondary" size="sm" disabled={busy(q.stay)} aria-label={`Arrived: ${q.names}`} onClick={() => answer(q, 'arrived')}>Arrived</Button>
                    : <Button variant="secondary" size="sm" disabled={busy(q.stay)} aria-label={`Left: ${q.names}`} onClick={() => answer(q, 'left')}>Left</Button>}
                  {!q.came && <Button variant="quiet" size="sm" disabled={busy(q.stay)} aria-label={`Didn’t come: ${q.names}`} onClick={() => {
                    if (window.confirm(`${q.names} didn’t come? The stay is cancelled and the bed goes back on the calendar. No email is sent.`)) answer(q, 'not_coming')
                  }}>Didn’t come</Button>}
                </>}
            </span>
          </li>
        )
      })}
    </>
  )
}
