# M20 — Stays (optional)

The record behind every stay, for a community that hosts guests, volunteers and people staying a while.
Built for Protopia first (Nov 2026; its proposal and Miro board live with that community). **Off unless the community turns it on**: `"stays": { …, "requests": true }` in `instance/config.jsonc`, the same key
as the prices (`lib/config.ts › STAYS_ON`).

A **stay** exists on its own, next to room bookings (M15). It can exist before it has a room (the waiting list),
holds everyone coming, and only becomes a room booking when an admin confirms it.

## Built so far

| Part | What | Status |
|---|---|---|
| 1 · The stay record | Tables, rules, placeholder profiles, the private link's token, retention | this PR |
| 2 · Admin (now People and Bookings) | a stay's page, Pipeline, Arrivals, Add a stay or a lead by hand | built (PR 2; reorganised, decision #112) |
| 3 · The stay request | The public booking link, Plan a stay, the private request page, emails | built (PR 3) |
| 4 · Finish booking | Agreements, payment with the reference, "I paid", "You're coming!" | built (PR 4) |

## Booking a stay (`book/`, `/book`, `/stay/<token>`)

One flow for both ways in, phone first (one question or one small group per screen, one line of help, one main
button; only the step's own content scrolls). It opens on its own (`StaysShell`: the community's mark, "About
<community>" in a new tab, Sign in), signed in or not.

| Screen | Asks |
|---|---|
| Place | One card per kind of place, and one per whole place (a kind with the `cabin` tag: each glass house, the bamboo house, booked as itself: `kinds.ts › groupKinds`), the nicest first (`kinds.ts › nicestFirst`: tag `cabin`, then private rooms, then dorm beds; the highest price a night first) (photo, one line, "from $X a night", **More about it**: photos, what's included, prices, where it is, Choose this); or "None of these work for me" + one line (`book/places.tsx`) |
| Dates | #181's calendar (`m15-bookings/StayCalendar`) for the chosen kind (a night is taken when all its beds are); the estimate; when it isn't free, the kinds that are, Change dates, Choose another place, None of these |
| Who's coming | Other adults (name, email for their invite) and children (name, age) |
| Contribute time | Yes or no; hours a week; daily work for their own projects |
| Where would you like to help | The circles, and work exchange before (only after a yes); a Yes opens "Tell us about it" (where, and for how long), saved as "Yes: …" in `exchange_experience` |
| Your details | Name, email, WhatsApp as two fields: the country's code (Costa Rica +506 first, then common ones, then A to Z; a number typed with its own + wins) and the number, saved as one `+50688887777` (`book/PhoneField.tsx`; signed in: only a missing WhatsApp) |
| Tell us about yourself | About them, what brings them, how they heard (only when the link doesn't say) |
| Who sees you | No account only: their profile as members would see it (photo from About you, name, what they're up to), then who sees what (name: people here while they are; profile: every member, or only the team; email, WhatsApp and stay: only the team), and **Do not show my profile to other members**, unticked, so it's shared unless they tick it (`answers.show_profile`) |
| Check and send | One summary card: the place's photo, name and estimate on top, then a row per answer with its icon and Change; "A request, not a commitment"; Turnstile |

- **The look** (decision #117): each screen has its mark (one icon on a pastel round) and "Step n of N" over the
  title, a stepped track, big tiles for yes or no, number tiles for the hours, a segmented control for short choices,
  people as cards.
- **On a desktop** (decisions #118, #119, from 1024px): the place step is a gallery, three places a row sized from the
  screen's height so both rows fit from 1280x720 up; every other step puts the question on the left and the answers on
  the right. The page scrolls (never a box inside it) and Back and Continue stay pinned to the bottom. Phones and
  tablets keep one column.
- **More about it** shows six weeks of free nights (`places.tsx › Availability`); **desk** and **private-bathroom** tags
  show in What's included and as marks on the card (`kinds.ts › shareOf`).
- **No WhatsApp** (`answers.no_whatsapp`): the words say phone; the stay page, People and the team's email offer Call and
  Text, never wa.me (`admin/next-action.ts` key `call`).
- **A photo of you** (optional, step 7, `PhotoPick.tsx`): without an account it's kept privately with the stay
  (`stay-photos` bucket, `stay_people.photo_path`; the team reads by signed link), signed in it's the profile photo,
  and it becomes the profile photo when the guest makes their account (`lib/photo.ts`; migration 20270114000100).
- **The private page** is `StayStatus.tsx` in every state the guest can land on (request sent, waiting list, confirmed,
  almost booked, you're coming, you're here, thank you, cancelled or declined): the summary card of Check and send
  (`SummaryCard.tsx`), the reference with Copy, where the stay is in the journey, and one main action: Change your
  request · Finish booking by <date> · Pay the rest · Ask for other dates. With nothing to do: Explore the portal /
  Join the portal, or Go back to the portal. Finish booking itself is `FinishFlow.tsx`.
- **Change your dates** (Sonia, 8 Dec 2026; `book/AskDates.tsx`, `lib/asked-dates.ts`): from Deposit paid to On site the
  booker asks for other dates under the stay's card (on site, only the leaving day). The calendar is the booking's own
  for their kind of place without their own nights; it shows the price difference (the whole stay priced again) and
  whether their bed is booked. Kept in `stays.asked_*` until the team answers on the stay page (Approve runs
  `stay_change_dates`, which clears it; Decline; both email the guest); the nights aren't held meanwhile. Next action
  **Answer: <dates>**.
- **Your stay** carries a tag in guest words (`lib/my-stay.ts › stayTag`): Waiting for approval, On the waiting list, Finish
  your booking by <date>, Booked, You're here. A booked stay whose booker still has money to pay says **Pay the rest ·
  $X** on the filled button (the private page's own sum; payments and charges are read with the service client after
  the person's session has read the stay). The tag is never cut: where it doesn't fit beside the dates it goes under them.
- **Card names** (`kinds.ts › cardLabel`, `oneOf`, `chosenLabel`): a whole place by its name (Glass house 1); several
  beds "Female dorm bed"; several rooms "Private rooms"; in sentences "A private room is available" (never "free": LEXICON); to the guest and the team "Female dorm
  bed" or "Private room" (the team picks which at Confirm). Prices on the place step say "plus 10% VAT" and every total
  "incl. 10% VAT" (`places.tsx › PLUS_VAT`, `INCL_VAT`, from `stays.vatPercent`); a dorm bed on work-trade is only food,
  so it says nothing about VAT.
- **Booking QA pass** (29 Nov): Change from Check and send goes back to the summary; a finished step on the progress bar
  is a button back to it (phone too); the line under the answers says what's still missing and goes once it's answered;
  Back and Continue stay at the bottom of the screen on a desktop (decision #139); the done screen shows the reference,
  "Didn't get the email? Send it again" (`/api/stays/lost-link`) and Explore <community>.
- **Booking re-test** (29 Nov, decision #145): the bar and "Step x of 9" count the same screens (Where to help stays,
  marked skipped); a card's marks sit on its photo from 640px; Back and Continue keep one width on every step; Check and
  send shows the long answers whole; More about it opens on the first available month; place photos come resized from
  `/_next/image` (`book/Thumb.tsx`, the IMAGES binding); Turnstile is loaded once, light theme.
- **A reload keeps the answers**: the step and answers are kept in `sessionStorage` (this tab only) until sent; the
  private link's edit mode doesn't keep them.
- **How people find it** (Sonia, 28 Nov): the website links straight to `/book`; the Welcome of joining at once offers
  **Stay with us** or **Join the portal**; signed in, the Dashboard's first card and the menu say **Stay with us**, or
  **Your stay** once they have a current or upcoming stay (buttons: `StayButtons.tsx`, `lib/my-stay.ts › stayCta`). **`/stay/me`** opens that
  stay's private page with a fresh link (the emailed one keeps working).
- **The public link**: `/book?via=instagram` (a channel), `?via=member:<username>` or `?via=<username>` (who shared it),
  `&room=<id>&from=YYYY-MM-DD&to=YYYY-MM-DD` to fill in. Read, never asked. **It is closed until Turnstile is set
  up** (`stays.turnstileSiteKey` + the `TURNSTILE_SECRET_KEY` secret): visitors see "Booking online opens soon"
  (`BookingClosed`); signed-in Plan a stay works regardless. `/api/stays/request` checks Turnstile and limits: 5 an
  hour and 15 a day per address, 3 a day per email (`lib/guard.ts`, `stay_request_log`).
- **Plan a stay** (signed in): the same page; name and email come from the account, the WhatsApp from an earlier
  stay, "about" from the profile (`public_bio`) and "what brings you" from step 2's `user_intake` when it exists.
  They land on their private page at once.
- **The private page** (`/stay/<token>`, `book/private-server.ts`, `PrivateStay.tsx`): opening it the first time
  confirms the email, joins the booker to their profile (an earlier placeholder: "stayed before"; their account; or
  a new placeholder) and sends the companions' invites (only now, so the form can't email strangers). It shows only
  what was entered (a companion's link shows names, not emails). Until an admin answers, the booker can change the
  request (the same screens, `mode="edit"`) or cancel it; the team is told. `/stay/lost`: a new link by email, the
  same answer whether or not the email is known.
- **Your account** (decisions #136, #140, `lib/account.ts`): the booking's **Your account** screen offers **Create
  account** (the email from Your details and a password) or **Continue as a guest**, with why and what members see.
  Create account makes the account with the request, its email not confirmed (Supabase signs in no unconfirmed
  email), and the stay isn't joined to it; opening the private link confirms it, for that request only. An email
  with an account already is left alone. Without an account, the private page's first card asks for a password
  (`AccountBox first`, `/account`; closed for a guest; never for an account someone has signed in to, placeholder or
  not); with one, it says Sign in. Both end in `finishAccount`.
  They can sign in at once; they appear in Members (`approved`) only once a deposit is checked (Sonia, 29 Nov):
  the Checked route calls `showInMembers`, and an account made after that is shown at once. Admin's Account reads the
  account itself (`admin-server.ts › withAccounts`), not `approved`.

## Applying to the apprentice program (Sonia, 6 Dec: option D)

On only when `stays.apprentice.summary` is set (Protopia's `instance/config.jsonc`; off everywhere else). It's a
quiet way in, not a third button: one line under the places ("Here for the apprentice program? Read about it") and
the hours step's "Want to become an apprentice? Read about it". The website's apply button can open it directly with
`/book?apprentice=1`.

- **Read first, back any time.** `program` shows the summary, price, months, group size and tracks; its left button
  and the head's link on every later step say **Back to my booking** and return to the exact step with every answer
  kept (`cameFrom`; "Book a stay instead" when there was no booking yet).
- **Three short questions** (`apply`): when they could start (the next 6 months or Flexible; guessed from the arrival
  month), up to 3 tracks (optional), and a scholarship with an optional note. Then the usual details, about you and
  account, and **Check and send your application**.
- **An application, not a booking.** The request is a `lead` stay with no dates or place; `answers.apprentice` holds
  `start`, `tracks`, `scholarship`, `scholarship_note` (`lib/input.ts`; no migration). The guest gets "Your apprentice
  application", the team "Apprentice application: …". Nobody becomes an apprentice by the form: if it's a yes, the
  team sets Type to Apprentice (that sets the price), then adds the dates and the place.
- **Admin:** People shows "Apprentice application" where the place would be, with the start, tracks and scholarship,
  and an **Apprentice applications** filter chip when there are any.
- **After sending:** until the team adds dates, the private page says **Application sent** (a first talk on WhatsApp
  within a few days, nothing to pay), shows the application in the summary card and has no Change; Your stay says
  "Application sent" (`MyStay.application`, `lib/my-stay.ts`). Built on the stay journey change (#233).

## Finish booking (`book/FinishFlow.tsx`, on the private link)

Once an admin confirms (the room is booked and held `holdDays`), the booker's private page says "Finish booking by
<date>". One screen each: **check your answers** (about, what brings them, WhatsApp with the wizard's country code and "I don't have WhatsApp" box, and "Create your
<community> Portal account?") → **your stay** (the stay agreement's first part filled in: room, dates, hours, food, total, deposit;
"Yes, that's right", or "Changes wanted": a line to the team; the hold stays) → **how we live here** (the Blueprint's
values as cards, one column on a phone with the first sentence and More, then the Community Agreements, each section folded to its title, Open all) → **your stay agreement**
(its terms, then one "I agree" for both, **signed**: the full name typed and a signature drawn with a finger or a mouse,
`book/SignatureBox.tsx`; both versions, the name and the time are kept: `agreements_version`, e.g.
`community 0.5 · stay 0.2`, `signed_name` and `agreed_at`; the drawing is a PNG in the private `stay-signatures` bucket,
`signature_path`, shown to the team on the stay's page) → **payment** (the deposit,
`deposit.max` or `deposit.percent` whichever is less, or the whole stay; the amount and the reference with Copy ("write your full name": Copy gives `STAY-4821 Maya Rivers`, the code first so a bank that cuts it keeps it); one
**Pay with Wise** button to the Wise link the admin made for that payment when confirming (`stays.pay_link`, and
`balance_link` for the balance), or, without one, the community's own Wise link (`stays.wise.payMe`, a Wisetag or a
`/pay/business/` link) with that payment's amount, currency and reference filled in (`lib/wise-link.ts`: Wise reads
`?amount=&currency=&description=`, the note at most 40 characters; documented by Wise for business links, read from its
page code for personal Wisetags, 1 Dec 2026), opening in a new tab, then "I paid"; a payment with no link at all shows
`stays.wise.details` with Copy, or, with none set, "We'll send you the payment details on WhatsApp", while the stay's
page tells admins it's not set up) → **I paid** (an optional screenshot into the private `stay-payments`
bucket) → **Almost booked!** ("Keep me posted"; keep visiting as a guest, or create your account). After the deposit
is checked: **"You're coming!"**, "Pay the rest" while a balance is due, and the same two boxes.

- **The agreements' text** (`lib/agreements.ts`, `book/AgreementText.tsx`; Sonia, 28 Nov): read live from the second
  brain (`knowledge.repo`; paths in `stays.agreements.note` and `.stayNote`; kept 5 minutes), so an edit there shows on
  the next Finish booking. Guests get the part above the first `---` line, without the review marks (`(approved)`,
  `(draft)`, `*(new)*`, **To fill** and **To decide** lines, italic notes). The stay agreement's `{{placeholders}}`
  come from the stay (`stayValues`: reference, people, kind of stay, dates, place, room price, hours, food, total,
  deposit, balance); an empty table row or `{{#if key}}…{{/if}}` block is left out. **Food** (`stays.food`: USD 20 a
  day from 20 hours a week, apprentices aside) is "for people who don't pay for accommodation". Under 20 hours every
  full `everyHours` a week take `offPerMonth` off a month, pro rata (`food.everyHours`, `food.offPerMonth`; `lib/work-trade.ts ›
  hoursOff`, decision #146). Decision #149 (Sonia, 4 Dec): the dorm bed for the hours only on a stay of
  `food.fromNights` nights or more (0 = any length; a shorter stay keeps the steps, full hours counted as `fromHours`);
  two adults who both do the full hours count twice (`stayPrice(…, { workers })`, floor: their food); an apprentice
  pays `stays.apprentice.perMonth` (food included, no VAT) only once the team sets the stay's type to Apprentice, and
  the hours step opens the apprentice program (below) when the community describes it, else links `stays.apprentice.url`
  ("Want to become an apprentice?"). Without the notes:
  the values and `agreements.url`, one "I agree", as before.
- **The agreements' saved copy** (`lib/agreement-copies.ts`, table `stay_agreement_copies`; 28 Nov, after the token
  lost access and guests agreed to "draft"): every read that works saves the note's text, version and read time when
  the text changed. A read that fails (no token, GitHub 401/403/404, network, 8-second timeout) uses that copy instead:
  the same parsing, the same version, the same steps. The team gets one email a day per note while it fails
  (`toTeamNotice.agreementsUnread` to `teamEmails`, saying why and from when the copy is; never a token). No copy yet:
  as before, logged as an error, the team still told. The copy fills itself on the first good read after the migration
  (`20270116000000`); a fallback is kept 1 minute, a good read 5. Local dev reads the copy but never records a failure
  or claims the day's email.
- **Routes**: `/api/stays/link/<token>/finish` (answers, stay, agree, posted; room and hours for links already open), `/paid` (multipart, source
  `guest`), `/account` (sets a password on a placeholder only, then `stays_promote`), and for admins
  `/api/stays/admin/<id>/check` (Checked, or record money received and check it: source `manual`; sends "You're
  coming!" the first time). **Payment is tracked by hand**: an admin taps Checked. The Wise email reader comes later
  and adds its payments with source `wise-email` (and `wise_seen`); Checked stays the admin's.
- **Daily jobs** (`/api/stays/daily`, POST with `x-stays-key` = the `STAYS_DAILY_SECRET` secret). With
  `"stays": { "dailyHour": 6 }` in instance config the Worker calls it itself: `scripts/instance.mjs` points wrangler at
  `web/worker.ts` (OpenNext's handler plus `scheduled`) and adds an hourly Cron Trigger; the job runs at that hour in
  `timeZone`, tried up to three times. Left out, nothing calls it (anyone with the key still can). The jobs: the hold
  reminder a day before, a hold that ran out without "I paid" lets the room go (back to Talking, the team told; not
  when the guest arrives today or is here: the summary asks the team), the balance reminder 3 days before arrival and once more a day later if still unpaid (never on the day: the team checks in person; not for test stays),
  Arriving and Left by the calendar, forgetting what's due (`stays_forget_due`, migration
  `20270105000100_stays_daily.sql`), and the morning summary to the team when something waits. Each reminder once per
  stay and the summary once a day, so a second run does nothing twice. Test stays (someone on them has
  `presence = 'test'`) get the guest's emails but no team email and no number in the summary; stays with no money here
  (imported from room bookings, no total) never get a payment reminder.
- **Members** (`20270105000000_stays_members.sql`): when an admin checks a stay's deposit, everyone on it with an
  account (a confirmed email) who is an explorer or joining member becomes a member; a guest who makes their account
  later is promoted then. Without an account they stay a guest. Nobody is moved down.

## Messages (`lib/messages.ts`, `lib/mail.ts`, `lib/email-layout.ts`, `lib/email-facts.ts`)

The proposal's list: subject says what happened, for which place and dates, with the stay's reference ("Your request
for Glass house 1, 14–31 Dec · STAY-4752"); a short warm headline, three lines at most, the **summary card** (the
place's photo, dates, nights, who's coming, the reference, the estimate or the team's total, where the stay stands in
the guest's words), **one button** to the portal, **what happens next**, and a footer (how to reach the team, why they
got it). Guests get a fresh private link in each email (`lib/notify.ts`), the team a link to the stay's page. The team's
emails are the same family made for acting fast (Sonia: "both for members and admins"): the facts card right under the
headline (what happened first, e.g. "Says they paid: $500"; then who with children's ages, when, where, the money, the
phone, the reference; a new request adds hours, skills and how they found us), one action (Open the stay, Check
payment, See the change), and WhatsApp, or **Call · Text** when the guest ticked "I don't have WhatsApp"
(`answers.no_whatsapp`). The morning summary is a card too (Applied, Payments to check, Ready to arrive…).

One email-safe layout for all (`lib/email-layout.ts`): tables and inline styles, 600px at most, a button Outlook draws
too, a dark version for mail apps that ask, and a plain-text part with the same words. **Kept plain for spam
filters** (28 Nov: the first emails in this layout went to Gmail's Spam): no hidden preview text, no images from
another host than the portal's own, and the button is the only link to the portal. The logo and the place's photo
live on Supabase storage, so they come through the portal's **`/email-img/<file>`** (`lib/email-images.ts`): only the
`branding` bucket, only the community's mark and the places' photos (`booking_items.photo_url`), cached a week;
anything else is a 404. Each builder returns a function of the stay's facts; `sendStayMessage` reads them once per email
(`lib/email-facts.ts`: two queries) and the email says less, never fails, when they can't be read. Whole dollars; a
hold's end date in the community's time zone. Preview every email with a made-up guest:
`instance/scripts/stay-emails-preview.ts`.

Sent with the meeting notes' SMTP code with settings of its own (`stays.email` → `STAYS_EMAIL_FROM`,
`STAYS_SMTP_HOST`, `STAYS_SMTP_PORT`; the `STAYS_SMTP_PASSWORD` secret, a Gmail app password), as "<community>
Portal", so it never turns on meeting-notes email. **After the response** (`afterResponse`: Next's `after()`, the
Worker's waitUntil under OpenNext), so "Send" on I paid or "Checked" on a stay's page doesn't wait on SMTP; the daily
job waits (`{ wait: true }`). `sendStayMessage(…, 'team', …)` looks up the team then too. **When the secret isn't set, or sending fails, the message goes into
the stay's log as "email not sent"** (subject only, never the link), and nothing else stops. Sent to the guest: request
sent / waiting list, added by someone, confirmed (Finish booking), almost booked (after "I paid"), you're coming,
declined, cancelled (when they cancel), lost link, and from the daily jobs the hold reminder and the balance due; to the
team: new request, changes wanted, "says they paid", Wise received, cancelled, a hold that ran out, and the morning
summary. With `stays.signupEmail` (`STAYS_SIGNUP_EMAIL=1`) the team also hears when someone makes an account
(`lib/signup-notice.ts`): when a Sign up's confirmation link is opened (`/auth/callback`, a confirmation from the last 15
minutes), or when a guest makes their account on the private link. Not for a booker's password chosen in the booking
form (the "New request" email covers them).

**Who "the team" is** (`lib/mail.ts › teamEmails`): the shared address in `stays.teamEmail` (one address or a list →
`STAYS_TEAM_EMAIL`, comma-separated) when it's set, so every team email reaches one inbox the team shares and test
bookings stay out of people's own inboxes (Protopia: its shared Gmail, Sonia, 28 Nov). When it's empty: every admin and
the hospitality lead(s), by their account emails. Either way a team email never goes to an address on that stay (the
morning summary excepted), so a test booking made with the shared address itself sends the team nothing.

## Admin: People and Bookings (decision #112; Sonia, 28 Nov)

"A people list with contacts as a regular CRM, and bookings with a calendar as we have now - that matches the team's split."
With Stays on the Admin menu is **Bookings**, then **People** (Sonia: "call it bookings and then people"), and Applications only while one is pending (`admin/StaysAdminPage.tsx › renderPeople,
renderBookingsAdmin`); without it, Applications, Bookings and People (roles) as before.

- **People** (`/admin/people`, the team's CRM sheet): **Applications to review** on top when any wait (stay requests
  before a yes whose next action is due, and join applications), money with no stay, then **Contacts** (the table, the team sheet's
  columns with a status pill and the next action; **Cards** has every action in the row). Tabs: Contacts · Pipeline ·
  Payments · Log · Months · **Roles** (`/admin/people/roles`, the old Permissions: roles, lead circles, join questions).
- **Bookings** (`/admin/bookings`, the team's Availability and Occupancy sheet): **Calendar** (default, three months by bed, scrolling sideways) ·
  **Arriving & leaving** (`?view=arrivals`) · **Work-trade** (`?view=work-trade`; the old `?view=contributions` opens it) ·
  **Rooms** (`/admin/bookings/rooms`) · **Tools & spaces** (`/admin/bookings/tools`). Words: decision #125.
- **Statuses** (`lib/stages.ts`), one list from the Miro board: Lead · Applied · In review · Call booked · Approved ·
  Waitlist · Declined · Deposit paid · Fully paid · Cancelled · Ready to arrive · On site · Departed. The database keeps
  its stage values; `lead` is new (migration 20270110000000: someone added by hand from a DM, no request yet; the
  hospitality lead moves between Lead, Applied, In review and Call booked). Declined is Not coming with
  `closed_as = 'declined'` (`statusOf`). **Missing items** (agreements, balance, arrival time, WhatsApp) is a flag on
  Ready to arrive. **Arrived?** is On site that nobody has confirmed (`stays.arrived_at` null, decision #157): the daily
  job moves a booked stay to On site on its arrival day, once; **Confirm arrival** (People, the side panel, the stay
  page) and **Arrived** (Arriving & leaving) call `public.stay_arrived` (migration 20270126000000), which logs it.
  Guests keep their own words on the private link.
- Old addresses: `/admin/stays` (and its `?view=`) and `/admin/stays/rooms` redirect; `/admin/places` opens Bookings ›
  Tools & spaces; `/admin/users` and `/admin/permissions` open Roles. A stay's page stays `/admin/stays/<id>`.

- **The team's sheets** (decision #111): Contacts' **Sheet view** (`admin/SheetTable.tsx`) shows the sheet's columns, switchable,
  and exports the team sheet's Contacts tab column for column (CSV, or tab-separated for Google Sheets). **Calendar** is three months from
  `?month=YYYY-MM` with a row per bed (`admin/SheetViews.tsx › MonthGrid`; fixed-width nights that scroll sideways, room
  names pinned, opening on today; the arrows move a month), requests as "?Name", free beds and "free if requests
  book" per night, room bookings with no stay included. **Months** (arrivals, nights sold, money, occupancy),
  **Work-trade** (`admin/WorkTrade.tsx`: the team sheet's Contributions tab, grouped Here now · Coming · Asking with each group's hours a week; admins set anyone's hours there, `stays.hours_per_week`, logged; the team sets the role) and **Log** (every event across stays). The **type** of a stay is worked out
  (`lib/guest-type.ts`) unless the team sets `stay_staff.guest_type`; Apprentice is never worked out, only set (#149). Addresses on `.invalid` count as no email.
- **Every person's next action** (`admin/next-action.ts`, shared by the rows and Today) is one clear button; the rest
  are under **More**, all done in the row (no page change), asking first where it can't be undone:
  Check payment (admins) · Reply on WhatsApp / by email (New) · Link not opened: send again (sent 2+ days ago, not opened, before arrival) ·
  Next step: … (late) · Confirm (admins; Talking, Call booked, Waiting list with a room and dates) · Send the Finish
  booking link (confirmed) · Remind about the balance (deposit paid) · Next step: … · Set a next step (an open stay with
  none) · Open. **Today** lists the rows whose action is due now (a Finish booking link when the hold ends tomorrow, a
  balance two weeks before arrival, Set a next step only for Talking, Call booked, Waiting list), most urgent first. More: WhatsApp, Email, Send the Meet link, Send their link (the email that fits the
  stage: `/api/stays/admin/<id>/send-link`), Add a note, Set the next step (and Done), Move the stage (the hospitality
  lead: New, Talking, Call booked), Confirm, Decline, Check payment, Open the stay.
- **Contacts** (`ContactsTable`, `contacts-server.ts`): one row per person who asked for or booked a stay (bookers and
  companions, with or without an account; **Everyone**, `?everyone=1`, adds people with no stay). Columns: name ·
  where they are (a pastel stage tag) · dates and room · next step (late in red) · money · came from · account · last
  touch. Search, **Needs action** (default on), stage chips with counts, sort. Under the chips, when the dashboard's
  **On site now** (by dates, `private.on_site_now`) differs from the On site chip (by status), a line names who makes the
  difference and why (`onSiteByDates`, decision #138). A dense table on computers, cards on
  phones; nothing scrolls sideways. Who has an account comes from the sign-in list (`auth.admin.listUsers`, one
  service-role call after the team check).
- **Today** (`ActionList`): only what needs someone now (new requests, payments to check, late next steps, links not
  opened, holds ending within a day, balances due within two weeks, arrivals within two days), most urgent first,
  each one tap; money with no stay found above.
- **Payments**: To check · Money with no stay found · Deposits due · Balances due.
- **Calendar** (`StayTimeline`): the next 8 weeks by room: booked, confirmed and held until paid, and requests (which
  hold nothing); two requests for the same nights are outlined in red. Every room and the inventory: Places.

## One stay, several rooms (decision #162; Roux, 28 Dec 2026)

`stay_rooms` holds one row per room **only when a stay has more than one**; a stay in one room is `stays.item_id` as before, and
`private.stay_beds` reads both. Every row of a booked stay has its own booking, so `bookings_no_overlap` still guards each night.
`stays.item_id` is the room of today (a nightly job turns it). Change it through `stay_rooms_set` (the whole plan), `stay_move` (a room, from
a day, to a day) or `stay_add`; never by writing the table. They refuse a taken room unless `p_share`, and never touch the price.
`lib/rooms.ts` works out the plan on screen (tested), `admin/RoomPlan.tsx` is the window, `admin/AddPerson.tsx` adds someone.
**Split a stay** cuts a bar where it is pressed (`CalendarBoard` keeps the cut, unsaved); each part then moves alone. While a bar is up, `fitIn`
says per room which nights are free, shared or full (as many people as places, or a booking with no stay), and `gapsAround` the empty nights beside it;
`admin/RoomFit.tsx` puts both in words, tags and the drawing in the window.
A booking made here for someone without an account has no `bookings.user_id`. Rules: `supabase/tests/stay-rooms-boundary.sql`.

## Room matching (Roux, 29 Dec 2026)

"Room suggestions" above the calendar (`admin/RoomMatching.tsx`), and "Find the best room" on a stay. `lib/match-rooms.ts` works out what is
possible, looking at every stay together: a bed for someone without one, or fewer room changes, also by swapping up to three guests who
haven't arrived. Its rules are at the top of the file. `lib/match-server.ts` saves the answers as `room_suggestions`. The AI has two small
jobs, and the portal does without it when it fails: to pick when several plans fit, and to read which kind of room someone wrote they'd like
(it must give back their words). It gets no names or contacts, only that one line and kinds and nights.

What happens by itself is set per kind of change in `room_match_settings`: `give` (a bed for someone without one, and only without any room
change), `later` and `here`. A person's button and the job both go through `public.room_suggestion_apply`: all moves or none, refused when
anything changed since, undone by `room_suggestion_undo`. Prices and dates never change here. The job `protopia-room-matching` looks every
ten minutes and calls `/api/stays/rooms` only when something changed. Rules: `supabase/tests/room-matching-boundary.sql`.

## The look (decision #116)

One colour per status (`admin/status-ui.ts`, `status.css`) in pills, chips (the legend, grouped Asking · Booked · Here ·
Done), the Pipeline and the Calendar. People: Applications to review as a strip; Contacts as a grid (`SheetTable`:
widths, Group by, a filter bar; on a phone only Name is pinned) or Cards (a phone's default); a row, a card or a strip card
opens the side panel (`PersonPanel`: **Open stay page** first, a room clash on top, then Status, Accommodation and the stay page's other sections, compact, each field changed where it stands (`StayFields`, `Inline`); its left edge drags to widen it, and in Bookings it docks beside the page (#158);
read from `GET /api/stays/admin/<id>`, with the actions under Next step; then where they are, the last 10 log lines; #138). Bookings: the Calendar (`CalendarBoard`: month, room type, Show requests, legend; room groups with free
beds); Rooms and Tools & spaces under Manage places. **Where they are** is member tiers' override (`public.presence`,
`set_presence`): On site, Away, Test account, with a note; beside a name it reads **Marked on site / Marked away** as a
square tag with a pin. Test accounts and their stays are left out of every People list and count and the menu's
(`lib/test-accounts.ts`); `/admin/people?tests=1` shows them.

## The pages (`admin/`)

People and Bookings are for admins and the hospitality lead (anyone else signed in sees one line saying who it's for). In the v4 menu under
Admin, only with the switch on (`core/lib/nav.ts`).

| View | What | File |
|---|---|---|
| **Pipeline** (`/admin/people?view=pipeline`) | A column per stage; on a phone one stage at a time, picked from a row of stages. Waiting list and Not coming folded | `PipelineBoard.tsx` |
| **Arriving & leaving** (`/admin/bookings?view=arrivals`) | Who arrives and leaves in the next seven days (and arrivals not marked yet, as Due), a row per stay whose name opens the person's side panel, with **Arrived** (`public.stay_arrived`: sets On site, or confirms an Arrived? stay, logged; admins only) once the day has come (decisions #137, #157), then **Undo** for 8 seconds (back to the status it had, or back to Arrived?; later, the stay page's More has **Not arrived yet**, decision #138). Someone who arrives and leaves within the week is in both lists, each row saying the other day, and the tab counts people once (`comingGoingCount`). In order of value: the date and **arrival time** (the booker's `stay_contacts.arrival.time`; nothing asks for it yet, so it shows only once something saves it), room, nights, **still to pay** (`balanceDue` after checked payments: "still to pay", and "still to pay before they leave" for a leaver), **WhatsApp** (Call for someone without WhatsApp), and for a leaver **Next guest the same day** or **Free after** (another booked stay or a room booking starts in that room that day), or **Shared: the other guest stays on**. Test accounts are left out of every Bookings view and count (`admin/test-accounts.ts`). Diet and allergies (step 2's `user_food`) only when given, as tags. Admins and the hospitality lead only, the people who read phones in Contacts | `ComingGoing.tsx`, `ComingGoingList.tsx` |
| **A stay** (`/admin/stays/<id>`) | People (with emergency contacts for admins and the general manager), room and dates, the deal, payments (screenshots by signed link), answers, source, next step, the log; WhatsApp (wa.me) and the Meet link; admins: Confirm (with the Wise payment links they made for this stay, named with its reference), Decline, Checked, change room or dates, record a payment | `StayPage.tsx` |
| **Add a person** (`/admin/stays/new`) | Admins and the hospitality lead (entering a request or a **lead**, not approving it): the booking's fields by hand (a lead needs no dates or room, only WhatsApp or email), for the old website form or WhatsApp; placeholders for everyone at once | `AddStay.tsx` |

**The stay page's money** (`lib/money.ts`, Sonia's QA pass of 29 Nov): one breakdown in Deal and payment, nowhere
else. First match: **Booked before** (`stays.booked_before`: "Money in <stays.sheetName>", no figure, no reminder) ·
the **deal** (a total the team set: Total, Deposit, Extras, Paid, Still to pay) · a **deal note with no total** (the note
and "set the total"; no estimate that would contradict it) · the **estimate** (the place incl. VAT, what work-trade takes
off, food: "About $X, incl. 10% VAT"; under 20 hours, "Their 10 hours a week ($X off a month)", decision #146) · nothing. Admins **Set / Change the money** on any stay past Approve without
approving again (`/api/stays/admin/<id>/money`: no email, the room stays, logged; on a Booked before stay it ends Booked
before). Cancelled shows what was paid and that the portal refunds nothing. **Copy their private link**
(`/api/stays/admin/<id>/link`) makes a fresh link to send by WhatsApp when email fails; the log says one was made, never
the link. **Clashes** (`lib/clash.ts`): the same place on overlapping nights, both asking or booked, unless they share one
room booking (a room booked for two). The More menu offers only the status changes that fit (someone on site: Departed);
Cancelled asks first; Escape closes it.

Writes go through the browser client, so the database's rules decide (notes, next step, stage, checked); confirm,
decline and add go through `/api/stays/admin/…` because they may need a placeholder profile (service role) first.
Join applications waiting show at the top of People; Admin › Applications still opens them.

## The data (`supabase/migrations/20270104000000_stays.sql`)

| Table | Holds | Who reads |
|---|---|---|
| `stays` | Who booked (`booker_id`), dates, the room wanted (`item_id`) or "nothing I want is available" (`nothing_free`, `wish`), hours a week and skills, the answers as typed (`answers`), where it came from (`source_channel`, `source_by`, `source_note`: from the link, never asked), the stage, the deal (`total_amount`, `deposit_amount`, `hold_until`), the agreements' version, the room booking once confirmed (`booking_id`) | the people on it, admins, the hospitality lead |
| `stay_people` | Everyone coming, the booker first: name, email, child and age, their profile (placeholder or account), when their private link was first sent and first opened | the people on that stay, admins, the hospitality lead |
| `stay_links` | The private links' **hashes** (several per person: each email carries one) | the server only |
| `stay_request_log` | The booking link's limits per email and per address (hashed, 30 days) | the server only |
| `stay_contacts` | Phone (with country code, for WhatsApp), arrival details, media consent | admins, the hospitality lead |
| `stay_emergency` | The emergency contact | admins, `stay_settings.general_managers` |
| `stay_staff` | The next step and its date | admins, the hospitality lead |
| `stay_payments` | "I paid" (time, screenshot in the private `stay-payments` bucket), what Wise reported, who checked and when; `source`: the guest's "I paid", `manual` (an admin recorded money received) or `wise-email` (the email reader, later) | admins, the hospitality lead |
| `stay_charges` | Extra charges on a stay (migration 20270117000000): `food`, `laundry` or `other`, an amount and a note, added and removed in the stay page's **Deal and payment** (food presets from `stays.food.perDay`: a day, a week, the whole stay). Counted in **Still to pay** everywhere (`lib/deal.ts › balanceDue`: the total plus charges, less checked payments): the stay page, Contacts' money and To be paid, the guest's Pay the rest, the balance reminder. Paid through `stay_payments` like the rest; Deposit paid / Fully paid still follow the total alone. Every add and removal is logged (`deal`) | admins write, the hospitality lead reads |
| `stay_events` | The log of every touch: emails, link opened, stage changes, notes, WhatsApp, calls, payments | admins, the hospitality lead |
| `stay_agreement_copies` | The last good text of each agreements note (path, text, version, read time), whether it's failing and why, the last email to the team about it | the server only |
| `stay_settings` | One row: the general managers, the reference prefix (`STAY` → `STAY-4821`, set per community) | admins, the hospitality lead |

**Who does what.** A person reads their own stays (as the booker or one of the people on it), never the staff
tables. **Only admins** confirm (`stay_confirm`), decline (`stay_decline`), set the total and mark a payment checked
(`stay_payment_check`). The **hospitality lead** (a lead of a circle with the `hosting` duty, step 2's
`private.hosts_guests()`; Protopia: Hospitality) reads
everything but the emergency contacts, writes notes (`stay_events`, kinds note · whatsapp · call · next_step) and the
next step, and moves a stay between New, Talking and Call booked. **Guests with no account never touch the tables**:
server routes check the private link's token and use the service role. The rules are in the database
(`private.stays_guard`, the policies), proven by `supabase/tests/stays-boundary.sql`.

**Stages** (`lib/stages.ts`): New → Talking → Call booked → Confirmed → Deposit paid → Fully paid → Arriving → On site
→ Left, or Not coming (`closed_as`: declined or cancelled), or Waiting list. Every change is logged by the database.

**Confirming** (`stay_confirm`, admins): sets the total and deposit, the Wise payment links the admin made for this
stay (`pay_link`, `balance_link`), books the room for the booker on those nights
(`bookings`, so the calendar shows it taken, and `bookings_no_overlap` refuses a room that's taken), and holds it
`holdDays` (3) for Finish booking (`hold_until`). A request on its own holds nothing: two open requests for the same
room and nights are flagged to admins (`lib/overlaps.ts`).

**References**: made by the database (`private.new_stay_ref`), unique, `<prefix>-<4 digits>` (5 once they run out).
Guests are asked to write their **full name** in Wise's reference (easy to remember); the code is a bonus. The payments
reader (`lib/incoming.ts`) matches by the code when there is one, otherwise by name (`findByName`): a stay that can still
receive money (Confirmed, Deposit paid, Ready to arrive, Staying) with a guest whose first and last name are in the
reference (accents and case ignored), or else the sender's name. Several fit: the amount (deposit, whole stay or the
rest) decides. Still unclear: it waits in "money with no stay found" for an admin. The team's email says when it was
matched by name, and nothing is ever marked Checked by itself.

**Deposit** (`lib/deal.ts`): `deposit.max` or `deposit.percent` of the total, whichever is less ($500 or 50%).

## Placeholder profiles

Everyone who books gets a profile, without having to sign up: `lib/server.ts › ensurePlaceholder` makes an auth user
with no password and `approved = false` (v4.118: in bookings and the calendar, not in Members, search or counts), or
returns the profile that already has the email. It's called only once the email is proven or vouched for: when the
booker first opens their private link (`claimOnFirstOpen`, which also makes the companions' placeholders), or when an
admin adds a stay. A returning guest is joined to their earlier placeholder that way, never by an email typed into a
form. Children have no profile.

## The private link

`/stay/<token>`: 32 random bytes; only the SHA-256 is stored (`stay_links`). Each email carries a link of its own
(`issueLink`) and the older ones keep working; a lost link gets a new one. Opening one the first time confirms the
email (`stay_people.link_opened_at`).

## The shortest stay

`stays.minStay` in `instance/config.jsonc` (`lib/min-stay.ts`): 14 nights, for every place except a campsite. With `refuse`
false someone can still ask for less: the dates step says the team decides, and the team sees "Under two weeks" on the
request (New requests, the side panel, the stay page, the email). `refuse` true turns shorter requests down in the form
and on the server; nothing else changes. Stays the team adds, and dates a request has already, are never held to it.

## Days with no other guests

An admin ticks **No other guests on these days** on a calendar event (`events.closes_stays`) when a group has the whole
place. `lib/closed-days.ts`: every night from the day the event starts through the day it ends is closed to new
requests, on the calendars, in the form and on the server (request, change a request, ask for other dates). Guests read
"closed for a private event", never whose. A stay that exists keeps its nights; the team can still add and approve
people on closed days (Approve warns), which is how the event's own guests get in. Only admins set the tick or move the
event's dates (`private.events_guard_closes_stays`).

## Retreats

A retreat on Bookings (`lib/retreats.ts`, `admin/Retreats.tsx`) is an outside organiser's held or confirmed dates in The
year (`year_items`), or a calendar event that closes its days; the same one in both places shows once. **They have the whole
place** (`year_items.whole_place`, `20270502900000_protopia_whole_place.sql`) closes its nights just like the tick on an
event: `closedDays` reads both. Holding dates doesn't close anything by itself; someone ticks it. Before the column exists,
the events' closed days and the page still work.

Who has the place shows in words, an icon and a colour, on the chips, the row, the window and The year
(`KIND` in `lib/retreats.ts`, `20270503900000_protopia_whole_place_undecided.sql`): **Whole place** (true, the only one that
closes nights), **Alongside co-living** (false: a small event, other guests stay) and **Not decided yet** (empty, and where
every new one starts). An undecided one is settled in its window with one press.

- The calendar has a chip for each one ahead, a row on top and, with the whole place, a shade over every room; free beds
  read "–" on those nights. Held is dashed, confirmed is solid.
- Its window lists who comes for it (stays of the type **Event** on those nights), other guests, requests and the team.
  "Comes for it" sets that type; "Add someone to it" opens Add someone filled in. Every change has Undo.
- Adding someone else, or moving a stay, onto those nights says so and still works. Room matching never gives a free bed
  there by itself, except to the retreat's own people (`match-server.ts`).
- With a calendar event that closes the days, the days are changed on the event, so the two never differ.

## Keeping personal data

The database keeps `purge_after` up to date: phone, arrival details and the emergency contact 12 months after the
stay ends (or is cancelled); a declined request 6 months after it was declined. `private.stays_forget()` deletes
what is due; nothing runs it yet (the daily jobs are step 7).

## Second brain

Stays and the people on them are personal data: they stay in the portal and never go into the second brain. What
may go there later is counts and lessons with no names (step 8).

## Testing the rules

```
supabase/tests/run.sh stays-boundary.sql     # a throwaway Postgres 17 on 127.0.0.1 (PGPORT, default 54329)
```
