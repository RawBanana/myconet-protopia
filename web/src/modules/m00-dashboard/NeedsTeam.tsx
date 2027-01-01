import { Fragment, type ReactNode } from 'react'
import Link from 'next/link'
import { Icon, SectionHead, type IconName } from '@/core/components/v4'
import LinkArrow from '@/core/components/v4/LinkArrow'
import { gapsLine, type GapRow } from '@/modules/gaps/GapsNotice'
import { HERE_HREF, hereLine } from '@/modules/gaps/store'
import { filesLine } from '@/modules/chat/lib'
import { questionsLine } from '@/modules/whatsapp/ai/topics'
import BirthdayLines from '@/modules/birthdays/BirthdayLines'
import type { Upcoming } from '@/modules/birthdays/birthdays'
import StillComing from '@/modules/ties/StillComing'
import DayQuestions from '@/modules/ties/DayQuestions'
import { asksLine, heldLine, type DayQuestion, type StillComing as Arrival, type Ties } from '@/modules/ties/ties'
import '@/modules/ties/ties.css'

/**
 * On Today, for whoever runs the place: everything that waits for the team in one box, most urgent first (Roux, 28 Dec
 * 2026). Who arrived, who left and who still comes is answered right here; the rest opens where it's settled. Who gets which line: the database decides
 * for arrivals and what's left behind, `gaps` is empty for anyone who doesn't look after people's details.
 * Who is here now comes before the rest: someone can walk over and ask them (Roux, 29 Dec).
 * Something new that needs the team is a line here, never a box of its own.
 */
export default function NeedsTeam({ gaps, questions, files, ties, days, arrivals, birthdays, today }: { gaps: GapRow[]; /** What guests asked that has no answer; admins only */ questions?: { confirm: number; team: number }; /** How full the chat's photos are; admins only */ files?: number | null; ties: Ties; /** Has someone arrived, has someone left */ days: DayQuestion[]; arrivals: Arrival[]; /** In the next 7 days; empty for anyone who isn't on the team */ birthdays: Upcoming[]; today: string }) {
  const held = heldLine(ties.leaving)
  const here = hereLine(gaps)
  const asked = questions && questionsLine(questions)
  const full = filesLine(files)
  if (!days.length && !arrivals.length && !birthdays.length && !held && !ties.asks && !gaps.length && !asked && !full) return null
  return (
    <section aria-label="Needs the team" className="tdy-needs">
      <SectionHead title="Needs the team" />
      <ul className="tie-list">
        <DayQuestions rows={days} today={today} />
        <StillComing rows={arrivals} today={today} />
        <BirthdayLines team rows={birthdays} today={today} />
        {here && <Line icon="users" href={HERE_HREF} title={here.title} line={<>
          {/* A name and what to ask apart, so the second can be in the reader's language */}
          {here.who.map((p, i) => <Fragment key={i}>{i > 0 && ' · '}<span translate="no">{p.about}</span>: <span>{p.asks}</span></Fragment>)}
          {here.more > 0 && <>{' · '}<span>and {here.more} more</span></>}
        </>} />}
        {asked && <Line icon="chat" href="/admin/whatsapp/ai#questions" {...asked} />}
        {full && <Line icon="camera" href="/chat" {...full} />}
        {held && <Line icon="handshake" href="/handover" {...held} />}
        {ties.asks > 0 && <Line icon="flag" href="/order#answers" {...asksLine(ties.asks)} />}
        {gaps.length > 0 && <Line icon="alert" href="/data-gaps" {...gapsLine(gaps)} />}
      </ul>
    </section>
  )
}

function Line({ icon, title, line, href }: { icon: IconName; title: string; line: ReactNode; href: string }) {
  return (
    <li>
      <Link href={href} className="tie-line">
        <Icon name={icon} size={20} className="tie-icon" />
        <span className="tie-main"><b>{title}</b><small>{line}</small></span>
        <LinkArrow />
      </Link>
    </li>
  )
}
