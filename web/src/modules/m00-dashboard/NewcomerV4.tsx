import { Icon, IconTile, List, ListRow, PageHeader } from '@/core/components/v4'
import { JOIN_AT_ONCE, MEMBER_TIERS } from '@/core/lib/instance'
import { loadMyTier, loadTierCounts, standingLine } from '@/core/lib/tiers'
import { TierNumbers } from '@/core/components/tiers/Tiers'
import { STAYS_ON } from '@/modules/m20-stays/lib/config'
import { loadMyStay, myStayLine, stayCta } from '@/modules/m20-stays/lib/my-stay'
import { StayButtons, StayCard } from '@/modules/m20-stays/StayButtons'
import GapsNotice, { loadOpenGaps } from '@/modules/gaps/GapsNotice'
import { loadJoinPath, JOIN_REVIEWER } from '@/core/lib/join-path'
import { fmtDate } from '@/core/lib/format'
import type { Db } from '@/core/types/database'
import '@/modules/m05-join/join-review.css'

/**
 * The first page before someone has joined (Sonia, 25 Nov; decision #94): only the way in, with their stay when they have
 * one. While exploring, one checklist; while the stewards read an application, a calm yellow card (design/decisions.md
 * #80, #81). Everyone who has joined gets TodayV4.
 */
export default async function NewcomerV4({ supabase, userId, role, firstName, communityName, application }: {
  supabase: Db; userId: string; role: string; firstName: string; communityName: string
  application: { status: string; created_at?: string | null } | null
}) {
  const [myStay, joinPath, tierCounts, myTier, gaps] = await Promise.all([
    STAYS_ON ? loadMyStay(supabase, userId) : null,
    loadJoinPath(supabase, userId, role),
    MEMBER_TIERS ? loadTierCounts(supabase) : null,
    MEMBER_TIERS ? loadMyTier(supabase, userId) : null,
    loadOpenGaps(supabase),
  ])
  const waiting = !!application && (application.status === 'pending' || application.status === 'reviewing')
  const standing = myTier ? standingLine(myTier, communityName) : `You’re exploring ${communityName}.`
  const stepHref = (key: string) => `/join?step=${key}`
  const sentOn = application?.created_at ? fmtDate(application.created_at, 'day') : null

  return (
    <div className="v4-page">
      <PageHeader title={`Welcome, ${firstName}`} subtitle={waiting ? standing : undefined} />
      <div className="nc-only">
        <div>
          {gaps.length > 0 && <GapsNotice gaps={gaps} userId={userId} team={false} />}
          {/* Join the portal / Stay with us / Your stay as buttons, first on the page (Sonia, 28 Nov) */}
          {/* With a stay: the Your stay card with its five steps (Sonia, 6 Dec, #154) */}
          {STAYS_ON && (myStay
            ? <StayCard cta={stayCta(true, false, myStay)} where={myStayLine(myStay).line} />
            : <StayButtons cta={stayCta(true, false, null)} className="stb-dash" />)}
          {tierCounts && <TierNumbers counts={tierCounts} />}
          {!waiting ? (
            <section className="v4-card nc-check" aria-labelledby="nc-check-h">
              {/* What the portal is and what's in it, before the way in (Sonia, 27 Nov: "this gives little background to
                  what the portal is; say what people can find here"). Same words as the visitor's Welcome (WelcomeV4) */}
              <h2 id="nc-check-h" className="nc-h">{communityName}’s portal</h2>
              <p className="nc-sub">One place where the people of {communityName} meet, plan and decide together.</p>
              <ul className="nc-here" aria-label="What you’ll find here">
                <li><a href="/members"><IconTile name="users" tone="grey" /><b>People</b><small>Who they are and what they offer</small></a></li>
                <li><a href="/calendar"><IconTile name="calendar" tone="grey" /><b>Calendar</b><small>Events, and who’s staying</small></a></li>
                <li><a href="/amenities"><IconTile name="home" tone="grey" /><b>The space</b><small>Where people live and work</small></a></li>
                <li className="off"><span><IconTile name="handshake" tone="grey" off /><b>Work together</b><small>Tasks and decisions, once you’ve joined</small></span></li>
              </ul>
              {JOIN_AT_ONCE ? (
                // Joining at once (decision #107): no steps to track, one button
                <>
                  <h3 className="nc-join">Join in a few minutes</h3>
                  <p className="nc-sub">A photo, a line about you and where you’re based. You’re in straight away.</p>
                  <a className="v4-btn v4-btn--primary nc-go" href="/join">Start joining</a>
                </>
              ) : <>
              <h3 className="nc-join">{joinPath.doneCount === 0
                ? `Join in ${joinPath.steps.length === 2 ? 'two' : 'three'} short steps`
                : `Joining: ${joinPath.doneCount} of ${joinPath.steps.length} done`}</h3>
              <ol className="nc-steps">
                {joinPath.steps.map((st, i) => {
                  const now = joinPath.next?.key === st.key
                  return (
                    <li key={st.key} className={`${st.done ? 'done' : ''}${now ? ' now' : ''}`}>
                      <a href={stepHref(st.key)} aria-current={now ? 'step' : undefined}>
                        <span className="nc-n" aria-hidden="true">{st.done ? <Icon name="check" size={16} /> : i + 1}</span>
                        <span className="nc-t"><b>{st.title}</b><small>{[
                          'Who we are and the values we live by',
                          joinPath.steps.length === 2 ? 'A few short questions, then Join the community' : 'A photo, a line, what you’d like to offer',
                          `${JOIN_REVIEWER.charAt(0).toUpperCase() + JOIN_REVIEWER.slice(1)} answers within a week`,
                        ][i]}</small></span>
                        <span className="nc-min">{st.done ? 'Done' : `${st.minutes} min`}</span>
                      </a>
                    </li>
                  )
                })}
              </ol>
              {joinPath.next && (
                <a className="v4-btn v4-btn--primary nc-go" href={stepHref(joinPath.next.key)}>
                  {joinPath.doneCount === 0 ? 'Start with step 1' : `Go to step ${joinPath.steps.indexOf(joinPath.next) + 1}`}
                </a>
              )}
              </>}
            </section>
          ) : (
            <>
              <section className="nc-wait" aria-labelledby="nc-wait-h">
                <small>Joining</small>
                <h2 id="nc-wait-h">With the stewards</h2>
                <p>{sentOn ? `Asked on ${sentOn}. ` : ''}{JOIN_REVIEWER.charAt(0).toUpperCase() + JOIN_REVIEWER.slice(1)} welcomes you within a week.</p>
              </section>
              <div className="v4-eyebrow rv-cardlabel">Meanwhile</div>
              <List>
                <ListRow href="/members" lead={<IconTile name="users" tone="grey" />} title="Meet the members" meta="What people offer and look for" trail={<Icon name="right" />} />
                <ListRow href="/calendar" lead={<IconTile name="calendar" tone="grey" />} title="What’s on" meta="Events you can come to" trail={<Icon name="right" />} />
                <ListRow href="/amenities" lead={<IconTile name="home" tone="grey" />} title="The space" meta="Where people live and work" trail={<Icon name="right" />} />
              </List>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
