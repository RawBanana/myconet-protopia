# Protopia: local changes

**Since 2026-12-16 (Roux) this repo is Protopia's own codebase and no longer tracks MyCoNet core (last core release taken: v4.182.0). The Core drift and Core update workflows are removed; edits outside `instance/` are no longer core exceptions.**

Changes made only for Protopia, not sent to MyCoNet core. One entry per change, newest first.
Mark an edit to a file outside `instance/` as **core exception**: the Core drift check fails until
it's moved into core or undone. Core releases and deploys go in `instance/log/` (one file per entry).

<!-- ## YYYY-MM-DD — Short title (who)
- What: …
- Why only here: …
- Files: `instance/…`
- Core later? yes / no / maybe -->

_No local changes yet: as of 2026-11-16 everything outside `instance/` matches core v4.18.1._
- Instance: `"design": "v4"` in instance/config.jsonc — Sonia's v4 look on for Protopia (Oscar, 2026-11-19).

## 2027-01-01 — Birthdays (Claude, for Roux)
- What: a birthday (day and month) on each person, asked for as a data gap, and a heads-up on Today from a week before. How: `web/src/modules/birthdays/README.md`.
- Files: `web/src/modules/birthdays/`, `web/src/modules/gaps/`, `web/src/modules/m00-dashboard/` (`NeedsTeam.tsx`, `TodayV4.tsx`), `web/src/modules/m01-network/ProfileSections.tsx`, `web/src/modules/people/` (`PersonCards.tsx`, `PersonPage.tsx`, `person-server.ts`), `web/src/core/i18n/dict/`, `web/scripts/i18n-lists.json`, `instance/migrations/20270521900000_protopia_birthdays.sql`, `instance/migrations/20270522900000_protopia_birthdays_asked_in_portal.sql`, `supabase/tests/birthdays-boundary.sql`.

## 2026-12-31 — Leads with a timeline (Claude, for Roux)
- What: everyone new becomes a lead by themselves, and someone's page has one timeline of everything with them. How: `web/src/modules/people/README.md`.
- Files: `web/src/modules/people/`, `web/src/app/people/`, `web/src/modules/inbox/` (`Inbox.tsx`, `PersonPanel.tsx`), `web/src/app/admin/inbox/page.tsx`, `web/src/modules/m20-stays/admin/AddPerson.tsx`, `web/src/core/components/LiveRefresh.tsx`, `web/src/core/lib/places.ts`, `instance/config.jsonc`, `instance/migrations/20270507900000_protopia_leads.sql`, `instance/migrations/20270511900000_protopia_leads_list_faster.sql`, `supabase/tests/leads-boundary.sql`.

## 2026-12-30 — Whole place, or alongside co-living (Claude, for Roux)
- What: each retreat says who has the place, on Bookings and The year; "not decided yet" is its own state. How: `web/src/modules/m20-stays/README.md`, "Retreats".
- Files: `web/src/modules/m20-stays/` (`lib/retreats.ts`, `admin/Retreats.tsx`, `admin/CalendarBoard.tsx`, `retreats.css`), `web/src/modules/year/` (`YearClient.tsx`, `lib.ts`, `year.css`), `web/src/app/calendar/year/page.tsx`, `instance/migrations/20270503900000_protopia_whole_place_undecided.sql`, `web/src/core/i18n/dict/es.json`.

## 2026-12-30 — Retreats on Bookings (Claude, for Roux)
- What: a row, a shade and a window for each retreat on the bookings calendar, and "They have the whole place", which closes its nights to new requests. How: `web/src/modules/m20-stays/README.md`, "Retreats".
- Files: `web/src/modules/m20-stays/` (`lib/retreats.ts`, `lib/closed-days-server.ts`, `lib/match-server.ts`, `admin/Retreats.tsx`, `admin/CalendarBoard.tsx`, `admin/SheetViews.tsx`, `admin/AddPerson.tsx`, `admin/RoomPlan.tsx`, `retreats.css`), `instance/migrations/20270502900000_protopia_whole_place.sql`, `web/src/core/i18n/dict/es.json`.
## 2026-12-30 — The portal as an iPhone and Android app (Claude, for Roux)
- What: a Capacitor app that shows the portal, with notifications for the chat, links that open in the app and the unread number on its icon; people can ask for their account to be deleted, which both stores require. How: `mobile/README.md`.
- Files: `mobile/`, `web/src/core/lib/native.ts`, `web/src/core/lib/native-touch.ts`, `web/src/core/components/NativeApp.tsx`, `web/src/core/components/BackLayer.tsx` (in every dialog, menu and filter sheet), `web/src/modules/chat/` (`fcm.ts`, `push-client.ts`, `server.ts`), `web/src/app/.well-known/`, `web/src/app/account/delete/`, `web/src/app/api/account/delete/`, `web/scripts/instance.mjs`, `instance/config.jsonc` ("app"), `instance/migrations/20270505900000_protopia_mobile_app.sql`, `supabase/tests/mobile-app-boundary.sql`.

## 2026-12-30 — The board's filter takes several choices (Claude, for Roux)
- What: one Filter window with tick boxes, search and counts for people, dates, projects, circles, subcircles and tags.
- Files: `web/src/modules/m07-ops/` (`FilterPanel.tsx`, `lib/board-filter.ts`, `OpsClient.tsx`, `OpsMenu.tsx`, `ops-menu.css`), `web/src/core/i18n/dict/`.

## 2026-12-29 — Rooms matched to people, by itself or after approval (Claude, for Roux)
- What: "Room suggestions" on Bookings, "Find the best room" on a stay, one press to make or undo all moves, a switch for each kind of change. How: `web/src/modules/m20-stays/README.md`.
- Files: `web/src/modules/m20-stays/` (`lib/match-rooms.ts`, `lib/match-server.ts`, `lib/room-kinds.ts`, `admin/RoomMatching.tsx`, `matching.css`), `web/src/app/api/stays/rooms/`, `instance/migrations/20270429900000_protopia_room_matching.sql`, `supabase/tests/room-matching-boundary.sql`.

## 2026-12-29 — Date requests in a stay's history (Claude, for Roux)
- What: the history allows the lines "Asked for other dates" and "Other dates answered", which it refused.
- Files: `instance/migrations/20270428900000_protopia_stay_date_lines.sql`.

## 2026-12-29 — Room warnings by the nights in that room (Claude, for Roux)
- What: "Already booked" and the other room checks on screen use each room's own nights for a stay in several rooms.
- Files: `web/src/modules/m20-stays/` (`lib/clash.ts`, `lib/rooms.ts`, `lib/asked-dates-server.ts`, `admin/admin-server.ts`, `admin/StayPage.tsx`, `admin/PersonPanel.tsx`, `admin/ComingGoing.tsx`).

## 2026-12-29 — Bookings: split a stay, and see what fits while moving someone (Claude, for Roux)
- What: "Split a stay" cuts a bar in two; free, shared and taken nights in every room while a bar is dragged; the confirmation draws the nights, sharing and gaps. How: `web/src/modules/m20-stays/README.md`.
- Files: `web/src/modules/m20-stays/` (`admin/RoomFit.tsx`, `admin/CalendarBoard.tsx`, `admin/RoomPlan.tsx`, `lib/rooms.ts`).

## 2026-12-29 — WhatsApp assistant beside the team, and queued messages asked for again (Claude, for Roux)
- What: general questions are answered while the team is in the conversation; a message that stays queued is asked for again.
- Files: `web/src/modules/whatsapp/ai/`, `instance/migrations/20270425900000_protopia_whatsapp_queue_retry.sql`.

## 2026-12-29 — Operations board in the order of events (Claude, for Roux)
- What: cards sorted by their step, overrides with who and why, questions about what has no place. How: `web/src/modules/m07-ops/README.md`.
- Files: `web/src/modules/m07-ops/`, `web/src/modules/gaps/`, `web/src/app/operations/page.tsx`,
  `instance/migrations/20270419900000_protopia_board_order.sql` (run it first).

## 2026-12-30 — Chat: every kind of group, chats between two, blocking (Claude, for Roux)
- What: private, open, outside and announcement groups, a group's link, a chat with one person, blocking. How: `web/src/modules/chat/README.md`.
- Files: `web/src/modules/chat/`, `web/src/app/chat/`, `web/src/app/auth/login/page.tsx`, `web/src/app/auth/callback/route.ts`,
  `web/src/core/components/shell/AppShell.tsx`, `web/src/modules/m05-join/JoinNow.tsx`, `instance/migrations/20270504900000_protopia_chat_group_kinds.sql` and `20270510900000_protopia_chat_files.sql` (run them first).

## 2026-12-29 — Chat: what needs someone shows in the inbox (Claude, for Roux)
- What: unanswered questions, problems and requests from the topics the portal may read, in Admin › Inbox. How: `web/src/modules/chat/README.md`.
- Files: `web/src/modules/chat/`, `web/src/modules/inbox/`, `web/src/app/api/chat/read/route.ts`, `web/worker.ts`, `instance/migrations/20270423900000_protopia_chat_inbox.sql`.

## 2026-12-29 — Traffic lights (Claude, for Roux)
- What: `/lights`, the main numbers as green, amber or red by part and circle, each opening down to what's behind it; one row on Today and Operations. How: `web/src/modules/lights/README.md`.
- Files: `web/src/modules/lights/`, `web/src/app/lights/`, `web/src/core/lib/nav.ts`, `web/src/modules/m00-dashboard/TodayV4.tsx`, `web/src/app/operations/page.tsx`,
  `instance/migrations/20270420900000_protopia_traffic_lights.sql` (run it first).

## 2026-12-29 — Chat: people start their own groups (Claude, for Roux)
- What: anyone starts a group and chooses who is in it; admins don't see it. How: `web/src/modules/chat/README.md`.
- Files: `web/src/modules/chat/`, `instance/migrations/20270416900000_protopia_chat_groups.sql` (run it first).

## 2026-12-29 — Chat: new look, typing, GIFs, an assistant (Claude, for Roux)
- What: Enter sends; typing dots; GIFs from KLIPY; `/chat?ask` with one's own history. How: `web/src/modules/chat/README.md`.
- Files: `web/src/modules/chat/`, `web/src/app/chat/page.tsx`, `web/src/app/api/chat/send/route.ts`, `web/src/app/api/assistant/route.ts`,
  `web/src/modules/assistant/lib/`, `instance/migrations/20270412900000_protopia_chat_2.sql` (run it first).

## 2026-12-28 — Info sheet and role cards (Claude, for Roux)
- What: `/info` as a bottom tab for everyone; ten role cards in the Playbook, with PDFs, opened from Today and the Schedule.
- Files: `web/src/modules/info/`, `web/src/app/info/`, `web/src/core/lib/nav.ts`, `instance/migrations/20270403900000_protopia_role_cards.sql` (run it first).

## 2026-12-28 — Shopping: the bulk list and the monthly stock count (Claude, for Roux)
- What: `/shopping?view=bulk`, the dry goods from the big shops: what's left, what to buy, what gets used between counts.
- Files: `web/src/modules/shopping/`, `web/src/app/shopping/page.tsx`, `web/src/app/api/shopping/route.ts`, `web/src/modules/m14-events/lib/deliveries.ts`,
  `instance/migrations/20270404900000_protopia_stock_count.sql`

## 2026-12-28 — Bookings by drag and drop, one stay in several rooms (Claude, for Roux)
- What: drag, confirm and undo on the calendar; add someone there, on the portal or not; the same on a person's page and on WhatsApp.
- Files: `web/src/modules/m20-stays/` (`lib/rooms.ts`, `admin/CalendarBoard.tsx`, `admin/RoomPlan.tsx`, `admin/AddPerson.tsx`, `rooms.css`),
  `web/src/modules/people/PersonCards.tsx`, `instance/migrations/20270330900000_protopia_stay_rooms.sql` (run it before this code goes live).

## 2026-12-25 — Today: each person's own first page (Claude, for Roux)
- What: turns, tasks and circles' tasks first; phone tabs by role; take a free task.
- Files: `web/src/modules/m00-dashboard/`, `web/src/core/lib/nav.ts`, `web/src/core/components/shell/`, `instance/migrations/20270308900000_protopia_today.sql`.
## 2026-12-25 — Everything editable in place on a phone (Claude, for Roux)
- What: Schedule one day at a time, pickers on Operations cards, Edit on People cards, thumb-size controls on every page. No migration.
- Files: see `instance/log/2026-12-25-edit-on-a-phone.md`.
## 2026-12-25 — Incubator sign-ups from the website (Claude, for Roux)
- What: the website's `/incubator` form calls `incubator_signup`. Sign-ups show under "Show who" on the incubator in Calendar › Year
  (admins), count towards the brain's measure, and open one task to answer them. People who can't make the dates go under "Next incubator".
- Files: `web/src/modules/year/ItemModal.tsx`, `web/src/modules/year/year.css`,
  `instance/migrations/20270311900000_protopia_incubator_signup.sql` (run it before this code goes live).

## 2026-12-23 — Shopping: the list, delivery days and costs (Claude, for Roux)
- What: module `shopping` (`/shopping`), deliveries on the Calendar, "bought / need / not there" on WhatsApp for whoever shops.
- Files: `web/src/modules/shopping/`, `web/src/app/shopping/`, `web/src/app/api/shopping/`, `web/src/modules/m14-events/lib/deliveries.ts`,
  `web/src/modules/whatsapp/team/anything.ts`, `instance/migrations/20270304900000_protopia_supply.sql`.

## 2026-12-23 — The living brain watches the core team and the year (Claude, for Roux)

- Three measures and proposals on `/brain`: roles without enough backups, on-site roles nobody would cover, dates past their
  decision day. Only `instance/migrations/20270305900000_protopia_brain_core_team.sql` (not applied yet).

## 2026-12-23 — Admin › Inbox: a fresh look (Claude, for Roux)

- Nothing moves while the page loads: WhatsApp contacts, labels and the AI's open questions come with the page.
- "Waiting on us" filter (they wrote last, or a booking request nobody answered); the newest one opens on a wide screen.
- Who someone is comes from People (`modules/inbox/people.ts` reads `loadBoard` with the admin's session; `people-line.ts`
  writes it with People's `whenWords`): Team shows as Team, and an old cancelled stay no longer says "Not coming".
- The WhatsApp name, labels and team note moved from the top of the chat into the person panel (ContactCard `inPanel`).
- Template sends read as their text or a readable name ("Team alert (template)"), not `protopia_team_alert`.
- The AI's team alerts say "Admin › Inbox" (engine.ts; the Lovable copy still needs the same line), and the AI and Team
  pages' eyebrow too.

## 2026-12-23 — Badges people can share (Claude, for Roux)
- What: badges given by admins or earned by staying and joining, each with a public page and picture its person can share.
  How and why: `web/src/modules/m08-contributions/README.md`, `instance/log/2026-12-23-badges.md`.
- Files: `instance/migrations/20270219900000_protopia_badges.sql`, `web/src/modules/m08-contributions/`, `web/src/app/badge/`,
  `AppShell.tsx`, `bell.ts`, `ProfileReview.tsx`, `app/u/[username]/`, `m20-stays/lib/{input,show}.ts`.

## 2026-12-23 — Camping as a place to stay, closed to guests (Claude, for Roux)
- What: campsites are places to stay like beds (Campsite 1…, code C1…), run together from Admin › Bookings › Manage places ›
  Camping: how many, one price a person, the words, the rain and path checks, and the switch that opens camping. Closed
  until an admin opens it. $30 a night is a provisional price. More: `instance/log/2026-12-23-camping.md`.
- Files: `instance/migrations/20270220900000_protopia_camping.sql`, `web/src/app/admin/bookings/camping/`,
  `web/src/modules/m20-stays/{admin/Camping.tsx,admin/camping-server.tsx,camping.css}`, small edits in `m20-stays` (booking
  form, room groups, bookings calendar) and `m15-bookings/lib/inventory.ts`.

## 2026-12-23 — Camping as a place to stay (Claude, for Roux)
- What: campsites for 2, 4 and up to 10 people are places to stay like beds, run together from Admin › Bookings › Manage places ›
  Camping: how many of each, one price a person, the most campers a night, days of notice, the words, the rain and path checks,
  the switch that opens it, what it brings, and the websites it is listed on. More: `instance/log/2026-12-23-camping.md`.
- Files: `instance/migrations/20270220900000_protopia_camping.sql`, `20270225900000_protopia_camping_range.sql`,
  `20270225900100_protopia_camping_results.sql`, `web/src/app/admin/bookings/camping/`, `web/src/modules/m20-stays/` (`camping.css`,
  `admin/Camping*.tsx`, `admin/camping-server.tsx`, `lib/camping*.ts`, small edits in the booking form, room groups, stay page and
  request API), `m15-bookings` (`lib/pricing.ts`: `each`, the price a person; `ItemModal`, `ItemFormModal`, `lib/inventory.ts`).

## 2026-12-23 — Community chat (Claude, for Roux)
- What: `/chat` (module `chat`): topics, live messages, mentions, unread counts, phone notifications, the portal as an
  installable app, and the portal reading the topics it may read to file ideas in Admin › Reports. How it works and who
  reads what: `web/src/modules/chat/README.md`. Log: `instance/log/2026-12-23-community-chat.md`.
- Files: `instance/config.jsonc`, `instance/migrations/20270221900000_protopia_chat.sql`, `web/src/modules/chat/`,
  `web/src/app/chat/`, `web/src/app/api/chat/`, `web/src/app/manifest.ts`, `web/src/app/layout.tsx`, `web/public/sw.js`,
  `web/public/app/`, `web/scripts/instance.mjs`, `web/src/app/api/stays/daily/route.ts`,
  `web/src/core/components/LiveRefresh.tsx`, `web/src/core/components/shell/{AppShell,MenuV4,TabBarV4}.tsx`,
  `web/src/core/lib/{bell,modules,nav}.ts`.

## 2026-12-23 — Data gaps (Roux)
- What: `/data-gaps`, one list of missing facts, filled in there or asked on WhatsApp one question at a time; a notice and a quick question on the Dashboard; badges on profiles; a menu item under Admin.
- Files: `web/src/modules/gaps/`, `web/src/app/data-gaps/`, `web/src/app/api/data-gaps/`, `web/src/core/lib/nav.ts`, `web/src/core/lib/menu-server.ts`, `web/src/core/components/shell/MenuV4.tsx`, `web/src/modules/m00-dashboard/DashboardV4.tsx`, `web/src/app/u/[username]/page.tsx`, `instance/migrations/20270227900000_protopia_data_gaps.sql`, `instance/migrations/20270228900000_protopia_whatsapp_anything.sql`, `web/src/modules/whatsapp/team/anything.ts`
- Core later? No.

## 2026-12-23 — Pages open at once and follow changes live (Claude, for Roux)
- What: the Worker runs beside the database (`cloudflare.placement`), pages load their data together, an outline shows on
  click, visited and menu pages are kept ready in the browser, and the Realtime channel `portal` tells open pages when a
  table changed. Why, numbers and what to know: `instance/log/2026-12-23-instant-pages.md`.
- Files: `instance/config.jsonc`, `instance/migrations/20270218900000_protopia_live_updates.sql`, `web/middleware.ts`,
  `web/next.config.ts`, `web/scripts/instance.mjs`, `web/src/app/**/loading.tsx`, `web/src/app/layout.tsx`,
  `web/src/core/components/{LiveRefresh,PageLoading}.tsx`, `web/src/core/lib/{supabase/server,use-server-state}.ts`, and the
  pages named in the log.

## 2026-12-21 — Admin › Inbox: Instagram DMs as a fourth source (Claude, for Roux)

- Roux: "check the Instagram messages and put them into the system as leads", through Meta directly (Postiz has no DMs).
- `modules/inbox/instagram-parse.ts` (signature check, webhook payload → events, tested), `instagram.ts` (save, profile
  lookup, someone new becomes a lead: a stay at stage 'lead', source 'instagram'; replies inside the 24-hour window),
  `InstagramThread.tsx` (bubbles, reply box). Routes: `/api/instagram/webhook` (GET verify, POST signed),
  `/api/admin/inbox/instagram` (send). Pink camera icon and an "Instagram" filter in the toolbar; until Meta is connected
  the filter shows "Instagram DMs aren't connected yet". Leads aren't listed as booking requests (the chat is).
- Config `"inbox": { "instagram": { "leads": true } }` → INSTAGRAM_ON, INSTAGRAM_AUTO_LEAD. Secrets still to add:
  INSTAGRAM_ACCESS_TOKEN, INSTAGRAM_APP_SECRET, INSTAGRAM_VERIFY_TOKEN.
- Migration `instance/migrations/20270215900000_protopia_inbox_instagram.sql` (instagram_contacts, instagram_messages).
  NOT applied: Roux applies it. Without it the Inbox shows Instagram as not connected yet.

## 2026-12-21 — Admin › WhatsApp becomes Admin › Inbox: WhatsApp, email and booking requests in one list (Claude, for Roux)
- What: Roux (21 Dec): "upgrading the WhatsApp page to be the inbox ... things from the portal, things from the email,
  things from the WhatsApp all in one place, correctly differentiated". `/admin/inbox` (menu "Inbox"; `/admin/whatsapp`
  redirects there) lists WhatsApp chats, emails to info@protopia.community and portal booking requests, each with a
  source mark, a filter per source, and chips linking the same person's chat, emails and booking (by phone and email).
  Emails arrive by Gmail forwarding info@ to Resend, whose `email.received` webhook calls `POST /api/email/inbound`
  (Svix-signed); replies go out by Gmail SMTP as info@ with In-Reply-To/References, so they thread and sit in Sent.
- Roux's first look (21 Dec, localhost): Admin moved to the top of the menu with Inbox first; one tight toolbar
  (search, source filters, labels, AI questions to answer, Live) instead of a header and a sentence; source marks use the
  icon set (chat, mail, bed) with an instant hover label; each row says who the person is (Volunteer · GH1 · Here until
  12 Jan); the right column is the person (stay, stage, dates, type, place, role, their words, diet and allergies) with
  the AI assistant and automatic replies folded under it; polling only says it can't reach the portal after 3 misses.
- Setup: migration `instance/migrations/20270212900000_protopia_inbox_email.sql` (table email_messages,
  not applied); secrets RESEND_API_KEY, RESEND_WEBHOOK_SECRET, INBOX_SMTP_PASSWORD; Gmail forwarding info@ → Resend.
- Files: `web/src/modules/inbox/*` (Inbox.tsx moved from whatsapp/WhatsAppInbox.tsx), `web/src/app/admin/inbox/page.tsx`,
  `web/src/app/admin/whatsapp/page.tsx`, `web/src/app/api/email/inbound/route.ts`, `web/src/app/api/admin/inbox/**`,
  `web/src/core/lib/nav.ts`, `web/src/modules/m18-meetings/lib/smtp.ts` (optional threading headers),
  `web/scripts/instance.mjs` and `instance/config.jsonc` ("inbox").

## 2026-12-21 — Projects: a layer above tasks (Claude, for Roux)
- What: a project has a page, one lead, start and target dates and progress, and holds tasks from any circle. Projects tab,
  project on each card, board filter, Select → Put in project. The table is `initiatives` (`projects` holds the tasks).
- Data: `instance/migrations/20270214900000_protopia_projects_layer.sql`, then
  `20270214900100_protopia_starter_projects.sql` (10 projects, 39 tasks). Not applied yet: Roux runs them by hand.
- Files: `web/src/modules/m07-ops/{Initiative*.tsx,initiatives.css,lib/initiatives*.ts,OpsClient.tsx,TaskModal.tsx,ProjectModal.tsx,BoardCards.tsx}`,
  `web/src/app/operations/{page.tsx,projects/}`, `web/src/core/types/supabase.ts`, `LEXICON.md`.

## 2026-12-21 — The year, the core team, the volunteer limit and "I'm interested" (Claude, for Roux)
- What: `/calendar/year`, `/circles/core-team`, `/coming-up` and a volunteer-limit warning at Approve. Details, and who
  reads what: `instance/log/2026-12-21-year-and-core-team.md`. Migration
  `instance/migrations/20270216900000_protopia_year_and_core_team.sql` (not applied yet).
- Files: `web/src/modules/{year,core-team}/`, `web/src/app/{calendar/year,circles/core-team,coming-up,api/coming-up}/`,
  `web/src/modules/m20-stays/admin/{VolunteerNote,StayPage}.tsx`, `web/src/modules/m20-stays/stays-admin.css`,
  `web/src/modules/m20-stays/book/BookFlow.tsx` (Turnstile exported), and a link each in
  `web/src/modules/m14-events/EventsClient.tsx` and `web/src/modules/m17-org/CirclesV4.tsx`.

## 2026-12-15 — Task board: search, Hide done, Select, change the lead, more people on a task (Claude, for Roux) · **core exception**
- What: from Roux and Alban's board review. Search box, Hide done, Select to move several cards (and on touch screens),
  Lead editable in a task's window, Also on it (more than one person on a task or subtask), and the meeting assistant
  gives due dates only for real deadlines. Core migration `20270203000000_task_people.sql` (applied to live 16 Dec, by Roux). Note:
  `changes/task-board-search-select-people.md`. Waiting on Oz or Sonia's OK.
- Why only here for now: asked for by Protopia; meant for core (written as a core change note).
- Files: `web/src/modules/m07-ops/{OpsClient.tsx,ProjectModal.tsx,TaskModal.tsx,PersonPicker.tsx,types.ts,ops-v4.css,task-window.css}`,
  `web/src/app/operations/{page.tsx,[id]/page.tsx}`, `web/src/modules/m18-meetings/lib/draft-tasks.ts`,
  `web/src/core/types/supabase.ts`, `supabase/migrations/20270203000000_task_people.sql`.
- Data: `instance/migrations/20270207900000_protopia_david_tasks_to_roux.sql` (David's open tasks to Roux; not applied).
- Core later? yes

## 2026-12-15 — Team check-ins on WhatsApp (Claude, for Roux)
- What: Admin › WhatsApp › Team. Chosen team members get a morning WhatsApp with their top open tasks from Operations
  (assigned to them, priority then due date), in English or Spanish, at their own time and days; admins can send anyone a
  question ("3 people arrive tomorrow, are the beds ready?"). Replies, typed or voice notes, are read by
  `web/src/modules/whatsapp/team/engine.ts` (Claude fills a fixed JSON; code keeps only the tasks and questions that were
  sent) and `public.whatsapp_team_apply()` changes status, due date, progress and notes, adds new tasks as drafts, and
  records answers. Every change is logged with Undo (or Apply/Dismiss in "suggest only" mode). The website sends the
  queued messages and routes team numbers' replies. Migration `instance/migrations/20270201900000_protopia_whatsapp_team.sql`
  (applied 15 Dec 2026, Roux's OK).
- Why only here: the WhatsApp module is Protopia's for now.

## 2026-12-15 — WhatsApp contacts with labels, linked to portal applications (Claude, for Roux)
- What: everyone who messages the WhatsApp number is saved as a contact (a trigger on `whatsapp_messages`; everyone
  who wrote before is added once). Admin › WhatsApp shows each contact's labels, a filter by label, and on the open
  chat: the team's name for them, labels (toggle, or type a new one), a note, and any portal stay application with the
  same phone number (`stay_contacts.phone`) linked to its stay page. The AI adds Stay / Volunteer / Apprentice / Event /
  Partnership / Guest from what the person asked about (a trigger on `whatsapp_ai_conversations.intent`), never removes
  one. Migration `instance/migrations/20270131900000_protopia_whatsapp_contacts.sql` (applied 15 Dec 2026).
- Also: the AI try box calls the site at protopiacommunity.com (the Lovable URL now redirects there).
- Also: each of our messages in the inbox shows who sent it (🤖 AI / Auto-reply / Laundry bot, or 👤 Team · portal / phone, from `whatsapp_messages.source`); the list says "AI:" instead of "You:" for the AI's.
- Why only here: the WhatsApp module is Protopia's for now.
- Files (**core exception**, like the rest of the WhatsApp module): `web/src/modules/whatsapp/{contacts.ts,ContactCard.tsx,WhatsAppInbox.tsx}`,
  `web/src/app/api/admin/whatsapp/contacts/route.ts`, `web/src/app/api/admin/whatsapp/ai/try/route.ts`.
- Core later? maybe, with the WhatsApp module.

## 2026-12-12 — WhatsApp AI: editable from the portal, questions log, keeps talking after one question (Claude, for Roux)
- What: one question the AI can't answer goes to the team (`ask_team`) and the AI keeps the chat; only partnerships,
  events, complaints, booking changes or a request for a person hand it over. Every question people ask is saved
  (`whatsapp_ai_questions`); open ones are answered on the new page Admin › WhatsApp › AI assistant (send to the guest,
  teach the AI). The same page edits facts (sections), the flow (steps), approved links, tone, rules, hand-off numbers
  and a second-brain source (off until it exists), keeps a history of saves, and has a "try a message" dry run (the
  Lovable site runs it with the admin's sign-in). Migration `instance/migrations/20270129900000_protopia_whatsapp_ai_config.sql`
  (applied 14 Dec 2026).
- Why only here: the WhatsApp module is Protopia's for now.
- Files (**core exception**, like the rest of the WhatsApp module): `web/src/modules/whatsapp/ai/*`,
  `web/src/app/admin/whatsapp/ai/page.tsx`, `web/src/app/api/admin/whatsapp/ai/{questions,history,try}/route.ts`.
- Core later? maybe, with the WhatsApp module.

## 2026-12-11 — WhatsApp AI assistant: from first message to a booked stay (Claude, for Roux)
- What: Admin › WhatsApp gets an "AI assistant" part: on/off (starts off), model (Claude Sonnet 5.5 by default), what it
  knows (started from the website's prices), which room the booking link opens on, who hears about each kind of
  hand-off, a daily reply limit and a pause after a person replies; per conversation its stage in the funnel, what it
  knows, Stop / Hand back to the AI, and its log. The brain is `web/src/modules/whatsapp/ai/engine.ts` (tested in
  `engine.test.ts`): Claude proposes a structured answer, the code decides (allowlisted actions, links built by code,
  prices and links in replies checked against the settings, guest text treated as data). The Lovable site runs it in its
  dispatcher after test mode and laundry, before the rules, with the `ANTHROPIC_API_KEY` secret (on the site only).
  Tables in `instance/migrations/20270128900000_protopia_whatsapp_ai.sql` (applied 11 Dec 2026 with Roux's OK: `instance/log/2026-12-11-whatsapp-ai-migration.md`).
- Why only here: builds on the WhatsApp module, Protopia-only for now.
- Files: `instance/migrations/20270128900000_protopia_whatsapp_ai.sql`; **core exception** until it ships in core:
  `web/src/modules/whatsapp/ai/`, `web/src/modules/whatsapp/RulesPanel.tsx`, `web/src/app/api/admin/whatsapp/ai/`.
  Needs Oz's or Sonia's OK.
- Core later? maybe, with the WhatsApp module.

## 2026-12-11 — Laundry: requests, the ledger, and WhatsApp (Claude, for Roux)
- What: the `"laundry"` module turned on in `instance/config.jsonc`: a Laundry tab (`/laundry`) where anyone signed in asks
  for laundry for their room, and admins keep the ledger (to weigh, owed, paid) at $5 a kilo. With laundry on WhatsApp
  turned on in its settings, "laundry room 4" sent to the number is logged and acknowledged, and the laundry person's
  "Room 4 3.2kg" weighs it and tells the room what it costs, with the payment link (a placeholder until there is one).
  Tables in `instance/migrations/20270127900000_protopia_laundry.sql` (applied 11 Dec 2026 with Roux's OK: `instance/log/2026-12-11-laundry-migration.md`). Respects WhatsApp test mode.
- Why only here: Protopia's laundry service; builds on the WhatsApp module, also Protopia-only for now.
- Files: `instance/config.jsonc`, `instance/migrations/20270127900000_protopia_laundry.sql`; **core exception** until it
  ships in core: `web/src/modules/laundry/`, `web/src/app/laundry/`, `web/src/app/api/laundry/`,
  `web/src/app/api/admin/laundry/`, `web/src/modules/whatsapp/runner.ts`, `web/src/app/api/whatsapp/rules/run/route.ts`,
  `web/src/core/lib/modules.ts`, `web/src/core/lib/nav.ts`, `web/scripts/instance.mjs`, `changes/laundry.md`. Needs Oz's or Sonia's OK.
- Core later? maybe: as an optional module, once another community wants it.

## 2026-12-11 — Admin › WhatsApp: incoming WhatsApp messages, live (Claude, for Roux)
- What: the `"whatsapp"` module turned on in `instance/config.jsonc`: an admin-only page, `/admin/whatsapp`, that lists
  the rows of `whatsapp_messages` (filled by the main website's WhatsApp webhook) and checks for new ones every 5 seconds.
  Admins can reply (free text inside WhatsApp's 24-hour window, an approved template outside it) and set automatic
  replies (tables, trigger and minute sweep in `instance/migrations/20270125900000_protopia_whatsapp_rules.sql`, applied
  11 Dec 2026 with Roux's OK: see `instance/log/2026-12-11-whatsapp-rules-migration.md`), with a test mode that limits
  automations to listed test numbers (`instance/migrations/20270126900000_protopia_whatsapp_test_mode.sql`, applied
  11 Dec 2026 with Roux's OK: see `instance/log/2026-12-11-whatsapp-test-mode-migration.md`). The rules, test mode and
  laundry's WhatsApp handling run in the Lovable website's dispatcher ("Protopia Community Hub"): the trigger on
  `whatsapp_messages` wakes it, and the minute pg_cron job (`private.whatsapp_rules_sweep`) calls
  `public.whatsapp_dispatch_poke('rules')` for delayed replies (applied live 11 Dec 2026). The portal's runner route
  (`POST /api/whatsapp/rules/run`) is no longer called; `WHATSAPP_RULES_KEY` and the Vault secret `whatsapp_rules_key`
  aren't needed. The portal keeps the admin page, the rules and test-mode tables, and the outbox inserts.
- Why only here: Protopia is the only community with a WhatsApp Business number and the `whatsapp_*` tables (made
  outside the repo's migrations).
- Files: `instance/config.jsonc`; **core exception** until it ships in core: `web/src/core/lib/modules.ts`,
  `web/src/core/lib/nav.ts`, `web/src/modules/whatsapp/`, `web/src/app/admin/whatsapp/`, `web/src/app/api/admin/whatsapp/`,
  `web/src/app/api/whatsapp/rules/run/`, `web/scripts/instance.mjs`, `instance/migrations/20270125900000_protopia_whatsapp_rules.sql`, `instance/migrations/20270126900000_protopia_whatsapp_test_mode.sql`, `changes/whatsapp-inbox.md`. Needs Oz's or Sonia's OK.
- Core later? yes: `npm run upstream` once the team agrees.

## 2026-12-11 — The account emails in Protopia's words (Claude, for Sonia)
- What: Supabase Auth's email templates (confirm email, reset password, sign-in link, invite, change email) rewritten
  and rendered with the booking emails' layout; applied to Supabase's Auth settings.
- Why only here: the words and the portal's address are Protopia's.
- Files: `instance/auth-emails/` (build.ts, the five templates, subjects.json, README.md)
- Core later? maybe: a core script that renders any community's account emails from its config

## 2026-12-06 — The apprentice program in the booking form (Claude, for Sonia)
- What: Protopia describes its apprentice program in `stays.apprentice` (summary, 6 months, 3–5 people, scholarships,
  the 8 tracks from the website), which turns on the booking form's quiet "Read about it" line and the application
  (Sonia's option D, 6 Dec). The code goes to core (`changes/apprentice-application.md`); until that release, the
  new keys are ignored.
- Why only here: the words and tracks are Protopia's own.
- Files: `instance/config.jsonc`
- Core later? the code yes (core PR); the words no

## 2026-12-04 — Stays: work-trade from a month, couples, apprentices (Claude, for Sonia) · **core exception**
- What: Sonia's 4 Dec pricing rules (decision #150): the dorm bed for 20 h only from a month's stay
  (`stays.food.fromNights`), the apprentice price only for a stay the team typed Apprentice (`stays.apprentice`), and
  `stayPrice` able to count two people on work-trade. No migration. Note: `changes/stays-work-trade-month-couples-apprentices.md`.
  5 Dec, same PR: the team's breakdown (`lib/money.ts`) shows what the hours take off in one line; no VAT note on a food-only total.
- Why only here for now: Protopia's prices; goes to core with the next round (the settings are off by default).
- Files: `web/src/modules/m20-stays/lib/{work-trade,guest-type,config,money,agreements,email-facts}.ts`,
  `web/src/modules/m20-stays/book/{BookFlow.tsx,StayStatus.tsx,private-server.ts}`,
  `web/src/modules/m20-stays/admin/{admin-server.ts,estimate.ts,contacts-server.ts,PersonPanel.tsx,StayPage.tsx,SheetTable.tsx}`,
  `web/src/modules/m20-stays/README.md`, `web/scripts/instance.mjs`.
- Core later? yes

## 2026-12-02 — Roles and their responsibilities in Roles & guides (Claude, for Sonia) · **core exception**
- What: a circle's Roles & guides tab (was Manuals & guides) shows each role (its description first); a lead's role is split into roles, each
  with its holder and time a day or a week, and every role has its responsibilities with their steps (agreed 28 Nov,
  reworked 4 Dec; words settled in LEXICON.md the same day). Circle and subcircle leads add and edit them in the portal, saved into the second brain with their
  name. No migration.
- Why only here for now: built in the community repo first, like the other recent work; goes to core with the next round.
- Files: `web/src/modules/m17-org/{lib/guides.ts,lib/guide-access.ts,lib/circle-extras.ts,GuideText.tsx,GuideEditor.tsx,ResponsibilityList.tsx,CirclesV4.tsx,circles-v4.css,README.md}`,
  `web/src/app/circles/guide/{page.tsx,edit/page.tsx}`, `web/src/app/api/circles/guides/route.ts`, `changes/role-manuals.md`, `LEXICON.md`.
- Core later? yes

## 2026-12-04 — Governance is for signed-in people: the database follows decision #74 (Claude, for Sonia)
- What: visitors who aren't signed in can no longer read proposals, votes or comments, or call
  `open_proposal_voter_roles()`; commenting opens at joining member. Explorers still read. Row rules only (the
  calendar's event query embeds proposals, so no grant is revoked). The screen already said "Sign in to read proposals".
- Why only here: the database half of closed PR #192, rebuilt as a Protopia migration (Sonia, 4 Dec). The same rule
  suits every community: worth sending to core later as its own migration.
- Files: `instance/migrations/20270122900000_protopia_governance_signed_in.sql`
- Core later? yes

## 2026-12-04 — #330 is in core v4.166.2 (Claude, for Sonia)
- The stay guest's Sign up prefill (#330) went to core as regen-Tribe/myconet#215, released as v4.166.2; this repo took it
  in #343. Its core-exception entry left this file. Everything outside `instance/` matches core v4.166.2.

## 2026-12-04 — Round 6 is in core v4.164.0–v4.166.0 (Claude, for Sonia)
- #286/#334 (the next step shows only what's yours, now behind `"nextStepMine"`, on here), #333 (Pay with Wise fills in the
  amount) and #331 (Who sees you, then Confirm and join) went to core as regen-Tribe/myconet#210, #209 and #211, released
  as v4.164.0, v4.165.0 and v4.166.0; this repo took them in #337, #338 and #339. Their core-exception entries left this file.

## 2026-11-29 — Round 5 is in core v4.163.1 (Claude, for Sonia)
- #324 (link emails say whether they went out), #325 (People panel follows a checked payment; one estimate for every stay) and #326 (the last re-test items: cancel feedback, VAT once per block, Whole stay links) went to core as regen-Tribe/myconet#207, released as v4.163.1; their core-exception entries left this file. Only #286 (the next step shows only what's yours) stays Protopia-only, by Sonia's choice.

## 2026-11-29 — Round 4 is in core v4.163.0 (Claude, for Sonia)
- What: #319 (work-trade under the full hours, migration 20270121000000) and #321 (the stay page at 1024 wide) went
  to core as regen-Tribe/myconet#206 (v4.163.0); this repo took it in #327. Their entry is removed. Round 5 (#324,
  #325, #326) is on its way; the next step (#286) stays Protopia-only.

## 2026-11-29 — Round 3 is in core v4.162.0 (Claude, for Sonia)
- What: #293, #299, #300, #306, #309, #311, #312, #314, #316 and #317 went to core as regen-Tribe/myconet#205
  (v4.162.0); this repo took it by hand with Protopia's newer side kept where #319 and #321 had changed the same
  files. Their entries are removed. Still Protopia-only: the next step (#286, Sonia's choice) and #319/#321, which
  go in round 4.

## 2026-11-29 — More core exceptions are in core: v4.158.0 and v4.161.0 (Claude, for Sonia)
- What: extra charges (#278) went to core as v4.158.0 (regen-Tribe/myconet#199); signatures (#297), the daily
  jobs' Cron Trigger (#301), the stay page's deal and progress bar (#294), About you and Who sees you (#289) and
  Edit profile's eye on every tab (#285) as v4.161.0 (regen-Tribe/myconet#201). Their entries are removed; this
  repo took them with the v4.161.1 update. Still Protopia-only below: the next step (#286, Sonia's choice) and the
  PRs merged after #201 was cut (#293, #299, #300, #306, #309, the QA fixes), which still need their own upstream.

## 2026-11-29 — Core exceptions are in core v4.155.0 (Claude, for Sonia)
- What: Stays, member tiers, the profile eyes and everything else listed here as **core exception** up to #284
  went to core as regen-Tribe/myconet#195 (v4.155.0, from PR #287); this repo took it in #291. Their entries
  are removed (git history keeps them). Here only: `stays.sheetName` in `instance/config.jsonc`, screenshots
  under `instance/design/screenshots/`. Log: instance/log/2026-11-29-core-exceptions-upstream.md.

## 2026-11-28 — Shop becomes a subcircle of Incubator (Claude, for Sonia)
- What: Sonia: "make shop a subcircle of incubator". Adds Shop under Incubator (an `org_units` team, with Shop's
  description) and archives the Shop circle. Shop had no tasks, events, members, leads or join requests.
- Why only here: Protopia's own circles. Data only, no code.
- Files: `instance/migrations/20270111900000_protopia_shop_under_incubator.sql`
- Undo: `update circles set archived_at = null where slug = 'shop'` and delete the Incubator › Shop subcircle.
- Core later? no

## 2026-11-22 — Governance on the design review layer (Sonia)
- What: Governance (`/governance`) clear at a glance, only with `"designReview": true` (core files, behind `DESIGN_REVIEW`):
  - tabs **Voting · Decided** with black counts; a proposal is decided once approved (2 of 3 people checks) or when its voting time is over, and never shows under Voting;
  - each proposal's state is a `Result`: Approved (good), Not approved (bad), Voting · N days left (yellow `attention` with a clock: waiting on votes, decision #40);
  - **+ New proposal** is the dark green main button (`primary`, #30 / #40), not the soft next-step green; no outlines on cards, tabs or chips (#37);
  - a proposal's page (checked against decisions #1–#49): it opens at `/governance?p=<id>`, so the top bar's ‹ Governance and the browser's back return to the list (the list keeps its tab for the visit); no second back link on the page; the proposal title stays the heading; on phones the vote and the 4 checks come before the description ("The proposal") and the discussion; the chosen vote is black; "Sign in to vote" is the dark green main button; no row lines between the checks;
  - each check on a card says its result in words (decision #49): Circle leads · consented / objected, All members · passed / not passed, Admins & advisors · approved / declined, waiting while nobody decided, AI · advice (or its fit on the proposal page: fits well / fits partly / doesn't fit); the proposal page shows the same words beside each check;
  - the 4 checks are `Result`s named who · how (Circle leads · consent, All members · majority vote, Admins & advisors · expert review, AI · Blueprint check): green passed, red objected / declined / didn't pass in time, outline waiting. No violet, blue or task-status pastels left on the page;
  - a 4-dot mark per proposal (the AI dot set apart, dashed while it has said nothing); the progress track on a proposal is hidden under the review because the dots and "N of 3 people checks passed · approved at 2" say the same;
  - the expert review button says **Decline** (the stored vote stays `reject`); the intro is one line;
  - visitors: no banner; "Sign in to vote" where the vote buttons are (joining / explorer get one line each there).
- Why only here: the review is tried on Protopia first; other communities get it when they turn the switch on.
- Files (core): `web/src/modules/m09-governance/GovernanceClient.tsx`, new `web/src/modules/m09-governance/governance-review.css`. Screenshots: `design/review-2026-11-22/governance/`.
- Core later? yes, with the rest of the review.

## 2026-11-22 — Design review layer, Protopia first (Sonia)
- What: the 22 Nov UX review (`instance/design/ux-review-2026-11-22.html`) applied behind a new switch, `"designReview": true` in `instance/config.jsonc`. Core files gain the switch (`DESIGN_REVIEW` in `web/src/core/lib/instance.ts`, `NEXT_PUBLIC_DESIGN_REVIEW` in `web/scripts/instance.mjs`, `data-review` on <html>, `web/src/app/v4-review.css`), so other communities see no change until they turn it on.
- With the switch on:
  - one title per screen (the phone top bar shows the name only once the heading scrolls away; no eyebrow on phones);
  - the profile completion bar leaves the top bar;
  - the Menu tab keeps its name;
  - six text sizes (inline sizes snap to their role); one label style; no italics;
  - new pill parts `Result`, `Count` and seals on `Tag`.
- Operations, visual only, with Oscar's information and flows kept:
  - the heading says Operations;
  - one view switch (Board · List · Updates · Circles);
  - Tasks / All subtasks sits with the board's filters;
  - Drafts to confirm and Ideas for later have counts on the right;
  - late is a yellow result badge, priority is a quiet badge (High = attention);
  - the Paused note became an info hint;
  - phones still open on the board (opening on the List waits on Oscar).
- Agreements is parked in the menu (no agreements yet); /agreements still works.
- Sonia's 22 Nov decisions are in `design/decisions.md` (#18–#29).
- `DESIGN-SYSTEM.md` is v4 only (the old look moved to `archive/DESIGN-SYSTEM-v3.md`); `design/decisions.md` started; `CLAUDE.md` points to both.
- Why only here: Sonia: "let's work on protopia for now, then we can apply to the rest later".
- Files: see the PR. All core edits are behind the switch and meant for core: **core exception until upstreamed**.
- Core later? Yes, with `npm run upstream` once Sonia is happy with it on Protopia.

## 2026-11-20 — Only admins edit the Blueprint (Sonia)
- What: `"blueprintEditors": "admins"` in `instance/config.jsonc` (core v4.66.0 `canEditBlueprint`: only admins see Edit Blueprint and can edit the wizard), and `instance/migrations/20261210100000_blueprint_admins_only.sql`: the `blueprints` insert/update, `community_values` write and `community_documents` insert/update/delete policies narrowed from circle leads + admins to admins. Reading is unchanged.
- Why only here: Sonia chose admins only for Protopia; other communities keep circle leads as Blueprint editors.
- Files: `instance/config.jsonc`, `instance/migrations/20261210100000_blueprint_admins_only.sql`
- Core later? No (the switch is in core; the rule is Protopia's choice). If core ever renames these policies, this migration needs checking.

## 2026-11-20 — the spiral beside "Protopia on MyCoNet" in the menu (Sonia)
- `instance/config.jsonc`: `brandMark` = the spiral cut from the logo, uploaded to the `branding` bucket as `mark-spiral.png`. Read by core v4.70.1 (`NEXT_PUBLIC_BRAND_MARK`). No core files changed here.

## 2026-11-20 — Places and accommodation from the second brain (Sonia, applied)
- What: `instance/migrations/20261212000000_protopia_places_from_brain.sql` (place descriptions/photos by slug, bookable rooms, cabins and dorm beds), photos in `instance/places-photos/`, upload script `instance/scripts/upload-place-photos.sh`.
- Why only here: Protopia's own land, rooms and photos.
- Files: `instance/migrations/20261212000000_protopia_places_from_brain.sql`, `instance/places-photos/*.jpg`, `instance/scripts/upload-place-photos.sh`
- Core later? No.

## 2026-12-28: Central tools for WhatsApp and AI apps (Roux)
- What: `public.hub_call` over an allow-list of tables and actions, used by WhatsApp and `/api/mcp`; the "Ask and change anything" section in Admin › WhatsApp › Team.
- Why only here: the lists name Protopia's own tables and functions.
- Files: `instance/migrations/20270329900000_protopia_hub.sql`, `web/src/modules/whatsapp/team/{hub,mcp,hub-store,styles}.ts`, `HubAdmin.tsx`, `anything.ts`, `web/src/app/api/mcp/route.ts`, `web/src/app/api/admin/whatsapp/hub/route.ts`, `supabase/tests/hub-boundary.sql`.
- Core later? No.

## 2026-12-28: A checklist for every guest (Roux)
- What: `/people/checklist` (the standard list), a checklist on each guest, "For our guests" on Today.
- Why only here: it checks Protopia's own WhatsApp messages and Playbook steps.
- Files: `instance/migrations/20270406900000_protopia_guest_steps.sql`, `web/src/modules/guest-steps/`, `web/src/app/people/checklist/`, one line each in `TodayV4.tsx`, `PersonPage.tsx`, `StayPage.tsx`, `PersonPanel.tsx`, `PeopleTabs.tsx`, `LiveRefresh.tsx`.
- Core later? No.

## 2026-12-28: Accounts and logins (Roux)
- What: `/admin/accounts`, the register of the community's accounts elsewhere, and accounts on Hand over.
- Why only here: asked for by Roux for Protopia's handovers.
- Files: `web/src/modules/accounts/`, `web/src/app/admin/accounts/`, `PeopleTabs.tsx`, `core/lib/nav.ts`, `LiveRefresh.tsx` (two reads), `modules/ties/`, `LEXICON.md`, `instance/migrations/20270407900000_protopia_accounts.sql`, `supabase/tests/accounts-boundary.sql`.
- Core later? Could be, once used.

## 2026-12-29: Marketing assets (Roux)
- What: `/marketing`, posters, photos, clips and logos in folders, with approval and a public link.
- Why only here: asked for by Roux for Protopia's posts; accepted people are Protopia's own rule.
- Files: `web/src/modules/marketing/`, `web/src/app/marketing/`, `web/src/app/api/marketing/`, `core/lib/nav.ts`, `core/lib/places.ts`, `core/components/v4/icons.ts` and `icon-meanings.ts` (folder, download), `core/types/supabase.ts`, `LEXICON.md`, `design/`, `instance/migrations/20270415900000_protopia_marketing_assets.sql`, `supabase/tests/marketing-assets-boundary.sql`.
- Core later? Could be, once used.

## 2026-12-29: The portal in Spanish (Roux)
- What: every page in the reader's language, Spanish first, with a language choice in the top bar. The same day also Portuguese, French, German, Italian and Dutch, for what guests and members see.
- Why only here: asked for by Roux for Protopia.
- Files: `web/src/core/i18n/`, `web/src/app/api/i18n/`, `web/scripts/i18n.mjs` and `i18n-lists.json`, `core/components/LanguagePicker.tsx`, `tsconfig.json` (`jsxImportSource`), `app/layout.tsx`, `AppTopBar.tsx`, `FocusShell.tsx`, `TopBarSearch.tsx`, `core/lib/places.ts`, `AuthReview.tsx`, `JoinNow.tsx`, `StaysShell.tsx`, `CalendarBoard.tsx` (weekday letters).
- Core later? Could be: nothing in it is Protopia's own.

## 2026-12-29: Guests' open questions, grouped (Roux)
- What: the WhatsApp assistant's open questions as topics to confirm or answer by voice; a line on Today, the first three on Data gaps.
- Why only here: the WhatsApp assistant is Protopia's own.
- Files: `web/src/modules/whatsapp/ai/` (`topics.ts`, `topics-server.ts`, `GuestQuestions.tsx`, `questions.css`, `AiAdmin.tsx`), `web/src/app/api/admin/whatsapp/ai/topics/`, `core/lib/use-speech.ts` (shared with `schedule/VoiceBox.tsx`), one line each in `NeedsTeam.tsx`, `TodayV4.tsx`, `GapsPage.tsx`, `brain/ai.ts`, `instance/migrations/20270426900000_protopia_guest_questions.sql`, `supabase/tests/guest-questions-boundary.sql`.
- Core later? No.

## 2026-12-29: WhatsApp questions for every role (Roux)
- What: people who live or stay here use the central tools on WhatsApp with a short list; a "Try a question" box.
- Why only here: builds on Protopia's central tools.
- Files: `web/src/modules/whatsapp/team/`, `web/src/app/api/admin/whatsapp/hub/`, `web/src/modules/whatsapp/ai/engine.ts`, `instance/migrations/20270422900000_protopia_hub_roles.sql`, `supabase/tests/hub-boundary.sql`.
- Core later? With the central tools.

## 2026-12-29: Marketing assets into Postiz, reason and use (Roux)
- What: approved files go into the Postiz schedule from `/marketing`, and what became of them comes back; a reason and uses to filter by.
- Why only here: Protopia posts through Postiz.
- Files: `web/src/modules/marketing/`, `web/src/app/api/marketing/posts/`, `core/types/supabase.ts`, `LEXICON.md`, `design/decisions.md`, `instance/migrations/20270417900000_protopia_marketing_posts.sql`, `supabase/tests/marketing-posts-boundary.sql`.
- Core later? Could be, once used.

## 2026-12-29: Living brain: voice notes, files, the Obsidian notes (Roux)
- What: record and upload on `/brain`, and read the second brain in with one button.
- Why only here: part of Protopia's living brain.
- Files: `web/src/modules/brain/`, `web/src/app/api/brain/{read,vault,tell}/`, `web/next.config.ts`, `web/public/_headers`.
- Core later? With the living brain.

## 2026-12-30: What the driver charges (Roux)
- What: Shopping › Driver, a price list people look up or ask in, also read by the AI chat and WhatsApp.
- Why only here: part of Protopia's shopping and central tools.
- Files: `web/src/modules/shopping/`, `web/src/app/shopping/page.tsx`, `web/src/app/api/shopping/route.ts`, `web/src/modules/assistant/lib/live.ts`, `web/src/core/lib/places.ts`, `instance/migrations/20270506900000_protopia_driver_prices.sql`, `supabase/tests/driver-prices.sql`.
- Core later? With shopping.

## 2026-12-31: Growth and tracked links (Roux)
- What: `/growth` (people here, coming and leaving, a projection, where contacts come from) and `/go/<code>`, a tracked link for every post, poster and bio.
- Why only here: builds on Protopia's leads and its posts through Postiz.
- Files: `web/src/modules/growth/`, `web/src/app/growth/`, `web/src/app/go/`, `web/src/modules/marketing/` (`postiz-server.ts`, `postiz.ts`, `PostingPlan.tsx`), `web/src/modules/m20-stays/book/` and `app/api/stays/request/route.ts` (the link goes along), `web/src/modules/people/` (which link someone came by), `core/lib/nav.ts`, `core/lib/places.ts`, `web/scripts/instance.mjs`, `instance/config.jsonc`, `instance/migrations/20270509900000_protopia_growth.sql`, `supabase/tests/growth-boundary.sql`.
- Core later? With the leads.

## 2027-01-01: Has someone arrived, has someone left (Roux)
- What: the team answers it on Today, one tap, with Undo.
- Why only here: part of Today's "Needs the team".
- Files: `web/src/modules/ties/` (`DayQuestions.tsx`, `ties.ts`), `web/src/modules/m00-dashboard/` (`NeedsTeam.tsx`, `TodayV4.tsx`), `web/src/modules/m20-stays/admin/` (`stage-moves.ts`, `ComingGoingList.tsx`), `core/i18n/dict/es.json`, `instance/migrations/20270518900000_protopia_arrived_and_left.sql`, `supabase/tests/arrived-and-left-boundary.sql`.
- Core later? Could be.

## 2027-01-01: Money in and out each month (Roux)
- What: `/money`, for admins: what came in and went out, what is agreed or planned for the months ahead, a monthly target, and what isn't known. Costs no other page has are entered there.
- Why only here: builds on Protopia's shopping, laundry and accounts.
- Files: `web/src/modules/money/`, `web/src/app/money/`, `core/lib/nav.ts`, `core/lib/places.ts`, `core/components/shell/` (`MenuV4.tsx`, `TopBarSearch.tsx`), `core/components/v4/` (`icons.ts`, `icon-meanings.ts`), `design/icons.md`, `core/i18n/dict/es.json`, `instance/migrations/20270520900000_protopia_money.sql`, `supabase/tests/money-boundary.sql`.
- Core later? Could be, with the stays.

## 2027-01-01: Who's here today, and jobs for the whole week (Roux)
- What: roles on the schedule go to one person for the whole week, someone else each week; weekdays someone is here, set on the schedule; "Away today" on People; the brain counts who is really here.
- Why only here: builds on Protopia's schedule.
- Files: `web/src/modules/schedule/` (`SchedulePage.tsx`, `DayView.tsx`, `SignUp.tsx`, `store.ts`), `web/src/app/schedule/page.tsx`, `web/src/app/api/schedule/route.ts`, `web/src/modules/people/` (`lenses.ts`, `words.ts`, `board-server.ts`, `PeopleBoard.tsx`, `PersonPage.tsx`), `web/src/modules/inbox/` (`people.ts`, `people-line.ts`), `core/i18n/dict/es.json`, `instance/migrations/20270523900000_protopia_here_days.sql`, `instance/migrations/20270524900000_protopia_here_and_weekly_jobs.sql`, `instance/migrations/20270525900000_protopia_schedule_a_week_at_a_time.sql`, `supabase/tests/here-days-boundary.sql`, `supabase/tests/weekly-jobs-boundary.sql`.
- Core later? With the schedule.

## 2027-01-01: Payments from Wise find their guest (Roux)
- What: money into the community's Wise account is put on the right stay and marked as paid when it's clear whose it is; the rest waits on `/money` under "Who is this from?". Only reads. Off without a key.
- Why only here: the list is on Protopia's Money page.
- Files: `web/src/modules/m20-stays/wise/`, `web/src/modules/m20-stays/lib/` (`incoming.ts`, `names.ts`, `messages.ts`, `types.ts`), `web/src/modules/m20-stays/admin/` (`StayPage.tsx`, `StaysAdminPage.tsx`, `UnmatchedMoney.tsx`, `admin-server.ts`), `web/src/modules/money/` (`WhoPaid.tsx`, `who.ts`, `MoneyPage.tsx`, `money.css`), `web/src/app/money/page.tsx`, `web/src/app/api/money/wise/`, `web/src/app/api/stays/` (`daily/route.ts`, `admin/[id]/check/route.ts`, `admin/incoming/` gone), `web/worker.ts`, `core/types/supabase.ts`, `core/i18n/dict/es.json`, `instance/migrations/20270526900000_protopia_wise.sql`, `supabase/tests/wise-boundary.sql`.
- Core later? Yes, with the stays: the connection and the matching aren't Protopia's own.
