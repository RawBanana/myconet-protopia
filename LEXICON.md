# MyCoNet lexicon

One word per idea, on every screen, in emails, in agent prompts and in the second brain. People
and agents read the community's knowledge outside the portal too, so the words have to hold up there.
If a word isn't here, use the plainest one a newcomer would understand.
Approved 2026-11-18 (Sonia). Change this file first, then the screens.
Changed 2026-11-20 (Sonia): **teams are subcircles**, and work is **tasks** with **subtasks**. Changed 2026-12-21 (Roux): **projects are back**, as a layer above tasks.
Changed 2026-12-04 (Sonia): a circle's notes are **roles**, their **responsibilities** with **steps**, and **guides**
(see "Roles and guides"); "manual" and "SOP" are gone from screens.

**Writing rules:** sentence case for buttons, headings and labels ("Create account", not "Create
Account"). Module names keep their capital ("Open Operations →"). Role names are lowercase inside a
sentence ("ask a circle lead").

## Modules: name = menu label = address

| Module | Say | Address | Not |
|---|---|---|---|
| M00 | **Today** | `/dashboard` | |
| M01 | **Members** | `/members` (profiles: `/u/{username}`); its card says "Who they are and what they offer" | Network, Community Network, Who's here (the list includes people who are away), Residents |
| M04 | **Blueprint** | `/blueprint` | community plan (as a name) |
| M05 | **Join** | `/join` | |
| M06 | **Agreements** | `/agreements` | Collaborations |
| M07 | **Operations** | `/operations` | Ops, Projects |
| M08 | **Achievements** | `/achievements` | Contributions (as the module name) |
| M09 | **Governance** | `/governance` | |
| M14 | **Calendar** | `/calendar` | Events (as the module name) |
| M15 | **Accommodation** | `/accommodation` | Stays, Places to stay |
| M16 | **Resources** | `/resources` | Bookings, Tools & spaces |
| M17 | **Circles** | `/circles` | org chart, Org |
| M18 | **Meetings** | `/meetings` | |
| M19 | **Map** | `/map` ("Map of {community}") | site plan, property map |

The old addresses (`/network`, `/ops`, `/contributions`, `/events`, `/stays`, `/bookings`, `/org`)
redirect permanently (`web/next.config.ts`), because notes and emails link to them. Code folders
(`m01-network`, `m07-ops`…) and table names keep their names.

### With the v4 look: the menu (Sonia, 2026-11-19)

Communities with `"design": "v4"` use the menu from `design/redesign-prototype` (`core/lib/nav.ts › menuGroups`).
Its groups are **You**, **Community**, **Working together** and **Admin**. On top: **Your next step**.
Where its names differ from the table above, these win, and each has its own address:

| Say | Address | Instead of |
|---|---|---|
| **Today** (each person's own first page) | `/dashboard` | Dashboard, My dashboard, Home |
| **Your turns** | Today: someone's meals, crews and roles on the schedule | shifts, duties |
| **Guest checklist** | `/people/checklist`: the **steps** for everyone who stays, each **automatic** or someone’s. On a guest: **Checklist** | Onboarding, to-do list, SOP |
| **About {community}** | `/about` | Blueprint as the page's name. "The Blueprint" is the document it's built from ("Edit Blueprint") |
| **Amenities & tools** | `/amenities` | Accommodation and Resources (one page now), Our place |
| **The year** | `/calendar/year`: the team's plan for a year, in three layers: **Open space** (what always runs) · **Flagship programs** (ours) · **Outside organisers** (hosted by others). A program is an **Idea**, **Held** (dates kept, not public), **Confirmed** (on the public calendar) or **Dropped** | Master calendar, planner, Roadmap |
| **Coming up** | `/coming-up`: public: confirmed programs, and ideas people can say **I'm interested** in | Upcoming events, Waitlist (that's a stay's status) |
| **Core team** | `/circles/core-team`: the roles that keep the place running: **Lead** · **Backup** (can stand in) · **Helps**. **To agree** until the core team said yes | Org chart, positions |
| **Everything** · **Mine** · **Here now** · **With nobody yet** | Order of events: whose work to show. Add a person, a role of the core team, a circle or a group (volunteers, arriving in two weeks) | Assignee, Unassigned, Filter by |
| **Scenario** · **Make this the plan** | `/order/scenarios`: trying out who does what, who is here and what comes first, beside **the plan**. **Stuck**: nobody has it, or whoever has it isn’t here | Simulation, Draft, Version, Apply |
| **Find** · **Art** · **Special place** | the Map: what people made or came across, added with **Add a find** | Artifact, POI, marker |
| **Trail**, its **stops** and **clues** | the Map: finds and places joined into a walk, shown one at a time | Route, tour |
| **Path** (of a trail), **walked** or **drawn** | the Map: the line between a trail’s stops | Track, route |
| **Marketing assets** | `/marketing`: **files** in **folders**. A file is a **Draft**, **Approved** or **Posted**; the **words that go with it**; a **public link** opens it without signing in. Its **reason** (why we have it) and what it's **good for** (post, story, poll…). **Schedule a post**: into Postiz, for a **channel** | Media library, DAM, caption, collection |
| **The space** | menu item (`/amenities`, `/map`) | the one menu item for Amenities & tools and the Map (v4.102.0); each page keeps its own name. Under the design review both pages are headed **The space**, with the views **Places · Map · My bookings** (decision #23). There is no Manage view (decision #43): whoever can manage a thing has an **Edit** button on its photo, and the requests and the inventory are in Admin › **Bookings** |
| **People** | `/admin/people` | with Stays on, the CRM (the team's CRM sheet; Sonia, 28 Nov): **Applications to review** on top (only when some wait), then **Contacts**; tabs **Contacts · Pipeline · Payments · Log · Months · Roles**. Without Stays, everyone's role and circles. `/admin/stays` opens here | Stays (as the admin page), CRM, Permissions, Users |
| **Roles** | `/admin/people/roles` | roles, the circles each person leads and is in, and the **Join questions**. `/admin/permissions` and `/admin/users` open here | Permissions, Users (admin) |
| **Accounts and logins** | `/admin/accounts` (People › **Accounts**) | what the community has with other companies and sites: whose it is, the **second step** when signing in, the **recovery codes**, and the note **for the next person**. Passwords live in the **password manager**, never here | Credentials, vault, MFA, 2FA (on screen) |
| **Bookings** | `/admin/bookings` | with Stays on, the team's Availability and Occupancy sheet: **Calendar** (a month by bed) · **Arriving & leaving** · **Work-trade** · **Rooms** · **Tools & spaces**. Without Stays, booking requests and the inventory. `/admin/places` opens here | Places, Manage, inventory (on screen) |
| **Status** (of a stay) | People | one list, from the Miro board's CRM sketch, in this order: **Lead** · **Applied** · **In review** · **Call booked** · **Approved** · **Waitlist** · **Declined** · **Deposit paid** · **Fully paid** · **Cancelled** · **Ready to arrive** · **On site** · **Departed**. **On site** is the same word as the member tier and Where they are (it was Staying until 28 Nov). Grouped on screen as **Asking** (Lead, Applied, In review, Call booked, Waitlist) · **Booked** (Approved, Deposit paid, Fully paid, Ready to arrive) · **On site** · **Done** (Departed, Cancelled, Declined). **Booked before the portal** is how Fully paid shows for a stay booked before the portal kept stays (`stays.booked_before`): it holds its bed like Fully paid, but the money is in the team's sheet, so every money figure says **Money in <the sheet's name>** instead (in the Booked group). **Missing items** is a flag on Ready to arrive, not a status. **Arrived?** is On site that the team hasn't confirmed: the daily job moves a booked stay to On site on its arrival day, in a pale dashed violet, until someone taps **Confirm arrival** (design #157). Guests keep their own words on their private page (Request sent, Confirmed, You're coming…), and see where their stay is as five steps, **Request · Confirmed · Booked · Paid · Here** (Your stay, the next step, My dashboard, the private page; design #154): Booked is signed with the deposit in, Paid is nothing left to pay | Stage, New, Talking, Confirmed, Waiting list, Not coming, Arriving, Staying, Here, Left (on screen) |
| **Lead** | People › **Leads** (`/people/leads`) | everyone new, from the first message, form, sign-up or request on: **New** · **In conversation** · **Asked to stay** · **Booked** · **Closed** (**Not interested**, **Not a lead**). As a stay's status, Lead still means a stay the team made with no request yet. The word stays in every language | Prospect, contact (as a status) |
| **Growth** | `/growth` | people here, coming and leaving, where **New contacts** (leads, as a number) come from, and **Links**: each has a **Short link** and a **Full link, with its UTM tags**. **Opened** is the short link pressed, **Visits** someone on the website. **Not known**: nobody can say how they found us | Analytics, conversions, traffic, unknown |
| **Timeline** | someone's page | everything with one person in the order it happened: messages, stay, money, tasks, notes | History, activity, log, What happened (on a person's page) |
| **Applications to review** | top of People | stay requests and join applications waiting for someone, each with its status and one next action | Today, Inbox |
| **Grid** / **Cards** | People › Contacts | Grid: one row per person, Name and Status pinned (on a phone only Name; **Cards** is a phone's default). **Team view** (default: status, next action, arrival, departure, type, **Hours a week**, **To be paid**, **Food**, then the rest) · **the team's sheet** (the team's CRM sheet's columns in its order, with hours and food after) · **Columns** · **All columns** · **Download as CSV** · **Copy for Google Sheets**. The next action shows only when there is one (filled = due now, outlined = can wait); otherwise the row says **Arrives in 5 days** / **Leaves tomorrow** / **Left 28 Nov**. A value nobody recorded says **not recorded**, never 0. Clicking a row opens the side panel with every field. Cards: every action in the row | Table, Spreadsheet, list view, Sheet view |
| **Type** (of a stay) | People | **Guest**, **Digital nomad**, **Volunteer**, **Apprentice**, **Event**: worked out from nights and hours (a worked-out type shows a **?**), or set by the team. Open (Sonia): the Type **Guest** (a stay with no hours) and the tier **Guest** (a person with a stay coming) share a word | Guest type (on screen; the export keeps the sheet's "Guest type or event") |
| **Months** / **Log** · **Work-trade** | People tabs · a Bookings tab | the team sheet's Monthly Arrivals and Totals · the team sheet's Interactions Log · the team sheet's Contributions tab (everyone who gives hours: room, dates, hours a week, where they'd help, role). `?view=contributions` still opens it | Monthly totals, Interactions, Volunteers, Contributions (for the hours) |
| **work-trade** | Bookings, the stay page, the team's emails | the arrangement: a guest gives hours a week to the community for a lower price or their room. Lowercase inside a sentence, with the hyphen ("10 hours a week of work-trade"); the arrangement, never a module's name. A guest's earlier "work exchange" elsewhere (Workaway, farms) keeps the travellers' word in the question they answer | Contributions, volunteering (for the arrangement), work exchange (for ours) |
| **Arriving & leaving** | a Bookings tab (`?view=arrivals`) | who comes and goes in the next seven days, with what the team needs on the day: date and arrival time, room, nights, still to pay, WhatsApp, and for a leaver whether the bed is taken again that day. Diet only when given | Arrivals (for both lists) |
| **Retreat** · **Whole place** · **Alongside co-living** · **Not decided yet** | Bookings › Calendar | a group with days of its own (a chip, a row on top) · nobody new can ask for its nights · other guests stay · nobody has said which. Held = kept for them, confirmed = settled. Someone who comes for it has the type Event | Group booking, buyout, blocked, full rental |
| **Rooms** / **Tools & spaces** | `/admin/bookings/rooms` · `/admin/bookings/tools` | the places to stay (prices, photos, approval, who stays where, room requests) · the tools and spaces (requests and inventory) | Places, Bookings › Manage |
| **Applications** | `/admin/applications` | join applications; with joining at once it shows in the menu only while one is pending | join applications in the menu, Join › admin review |
| **Stay with us** | `/book`: a button (v4 primary or secondary), never a text link or menu row: the menu's top, a strip under the top bar on phones, the top of the Dashboard, the Welcome, the space page | Plan a stay, Book a stay, Booking (as the invitation). A room's pop-up keeps **Plan a stay here** |
| **Your stay** | `/stay/me`: the button (with short dates, "Your stay · 10–24 Jan") that replaces Stay with us once someone has a current or upcoming stay | My booking, My stay |
| **Join the portal** | a button for visitors and explorers, first, beside Stay with us (the Welcome, the menu, the phone strip, the Dashboard) | Sign up (as the choice), Create account (as this button) |
| **Still to pay** | what a stay still owes: the total plus extra charges, after the checked payments. The same words on the stay page, People, Arriving & leaving and the guest's page | to collect, balance (on screen), outstanding |
| **Approve** / **Approved** | the team's yes to a stay (the button, the status, the team's emails and log); **Approve or decline** on the stay page | Confirm, Confirmed (team side). Guests read **Confirmed** on their page and emails; other requests (join, a booking request) keep **Accept / Decline** |
| **On site** · **Away** | Where they are: the status On site, the tier On site and the team's word (**Where they are**: From bookings · On site · Away · Test account) are one word. Beside a name the team's word reads **Marked on site** / **Marked away** (a square tag with a pin), so it never looks like the status pill. Someone the team marks On site with no stay (who lives here) shows under On site in People | Staying, Here, here now, resident, living here (for a person) |
| **Hours a week** · **Bed and food** · **Food** | work-trade in numbers (lib/work-trade.ts, #128): **20+ hours a week pay for a dorm bed** and the stay pays **food, $20 a day**; a nicer place costs **the difference from a dorm bed plus food** (Sonia, 28 Nov, to align with the hospitality lead). Under 20 the room's price applies (what fewer hours take off is the pricing proposal, not decided). People shows Hours a week and Food; To be paid is what work-trade leaves (marked **food** or **difference + food**) until the team sets a total | Time (as a label), full exchange, contribution (for the hours) |
| **hospitality lead** | the lead of the circle that hosts stays (`circles.duties = 'hosting'`): sees and moves stays before an admin's yes, never approves. In the team's emails: "an admin or the hospitality lead" | host, the hosting circle's lead |
| **the team** | to a guest, everyone who looks after their stay ("Write to the team") | names of roles in what a guest reads |
| **Booker** · **Placeholder profile** | on the stay page: the person who sent the request; a profile made for someone with no account yet | Booked (for the person), Guest profile |

With v4, the old addresses (`/blueprint`, `/accommodation`, `/resources`, `/admin/users`) redirect permanently to
these. Without v4 they stay as they are. Achievements leaves the menu (under your name, until badges show on
profiles). My tasks isn't a menu item: your open tasks are counted beside Today.

## Work

| Say | Means | Not |
|---|---|---|
| **project** | A bundle of tasks from any circle, with one lead, a start and a target date, and its own page. Project → tasks → subtasks (Roux, 2026-12-21; it was parked from 2026-11-20). Statuses: **Planned · Active · Paused · Done** | initiative (only in the code), programme |
| **task** | A piece of work on the Operations board, with a lead; it can have subtasks and be in one project | project, deliverable, to-do, action item* |
| **subtask** | One step inside a task, assigned to someone | sub-task, deliverable |
| **task idea** | A task someone suggested; it waits in Ideas. Button: "+ Suggest a task" | project idea, project proposal |
| **board** | The Operations board | Kanban |
| Columns | **Ideas → To do → In progress → Review → Done**, plus **Paused** on the main board for tasks with subtasks (status `backlog` shows as "To do") | Backlog |
| **lead** / **assigned to** | A task has a lead; a subtask is assigned to someone | owner |
| **sprint** | Only where a task has a sprint name set | |
| **draft** | A task the assistant suggested from a meeting, waiting for a circle lead or admin to confirm or decline it. The list is **Drafts to confirm** | to decide, pending task |
| **watch** | Follow a task or subtask: its changes reach you. Button **Watch** / **Watching**; "3 watching" | subscribe, subscriber, follow |
| **tag** | A short word on a task or subtask to group work across circles, e.g. *Shopping list*, *Research*. Pills in a delicate tint of their own; filter **Tag** | label, category |
| **focus mode** | The board showing only **To do · In progress · Review · Done**. Button **Focus** | compact view |
| **added by** | Who put a task on the board: a member's name, or *the assistant* (from a meeting) | created by, author, owner |
| **Open full page** | From a task's window to its own page (offers, updates, events) | expand, details |

**How it maps to the data (for code and agents):** the `projects` table holds tasks (the ones that can have
subtasks); `deliverables` holds their subtasks, and a deliverable with no project is a task of its own on the
board. Table and column names stay as they are; only the words change. A **project** on screen is a row of `initiatives`;
`projects.initiative_id` and `deliverables.initiative_id` say which one a task is in (a subtask follows its task).

\* "Action items" is only the meeting tool's own word, before they become tasks.

## Agreements and decisions

| Say | Means | Not |
|---|---|---|
| **agreement** | An offer to help on a task, with what you give and get: proposed → **accepted** / **declined**. While it waits its status reads **Proposed** | collaboration proposal, support; Pending, Pending review, Under review (as its status) |
| **proposal** | Only in Governance: something put to a decision | |
| **decision** | A proposal that was approved; also its note in the second brain | |
| **Accept / Decline** | Answering a request (join, a booking request); a stay is **Approved** / **Declined** | Reject, Rejected |

## Governance

Every proposal gets **4 checks** at once and is **Approved** when 2 of the 3 people checks pass; the
AI · Blueprint check is advice and doesn't count (decided by Sonia, 2026-11-19). Name each check **who · how**:
**Circle leads · consent**, **All members · majority vote**, **Admins & advisors · expert review**,
**AI · Blueprint check**. Statuses: **Approved** / **Not approved**. Say "checks", not "layers";
never "L1–L4", "CL", "live" or "threshold". "Sociocracy / Democracy / Meritocracy" only in a short
"How we decide" explanation.

## People and groups

| Say | Not |
|---|---|
| **member(s)**, **people** on screen; "user" only in admin | user |
| Roles: **explorer**, **joining member**, **member**, **task lead**, **circle lead**, **advisor**, **admin** | CL, Joining Member, project lead |
| **circle**: a standing group that looks after an area of community life | |
| **subcircle**: a smaller, lasting group inside a circle, with its own members and lead | team, unit, pod, guild, working group |
| **Community stewards**: the one circle that looks after every circle | |

## Roles and guides

How a circle works, kept as notes in its circle folder and shown on its **Roles & guides** tab (Sonia, 2026-12-04).
A circle's **role** is something one person looks after; the portal's **Roles** above (explorer … admin) are what
someone may do on the portal. Where both could be meant, say "the Kitchen lead role" or "their portal role".

| Say | Means | Not |
|---|---|---|
| **role** | What one person looks after in a circle, with who holds it (**Held by**) and the time it takes **a day** and/or **a week**, e.g. *Kitchen lead*, *Kitchen closer*. A lead's role is split into **roles** of its own (*Stock and shopping*), one level deep. When it needs several people with their own lead and meetings, it becomes a **subcircle** | job, position, micro-role, duty |
| **responsibility** | Something a role does again and again (daily, weekly, every dinner), with its time and **when**; it goes with its role and its holder | task (that's done once), chore, duty |
| **steps** | How to do a responsibility, one by one, and **Done when**. This is the SOP, inside the responsibility, never a separate note | SOP (on screen), procedure, how-to, manual |
| **guide** | A note for everyone who uses the circle's spaces or work, not only a role's holder: house rules, how something works, e.g. *Kitchen routines*. It lives in the circle's `guides/` folder; the circle's other notes (plans, research) are **other notes**, not guides | manual, SOP, handbook (except the community's Handbook itself), doc |
| **Roles & guides** | The circle's tab with its roles and guides | Manuals & guides, Manuals, Org |

One-off work is a **task** on the board, not a responsibility. After a meeting: what's decided once goes on the board;
a change to how something is done goes into that responsibility's steps, in place.

## Joining

The way in, the same words on Join, the menu's next step and My dashboard (design review, 2026-11-22).

| Say | Means | Not |
|---|---|---|
| **visitor** | Someone looking around who isn't signed in | guest |
| **Start joining** | The button, and the Join page's heading | Join application, M05 |
| **Get to know us · About you** | The two join steps (decisions #80, #90, #93; three with **Apply** without the design review): read the values and agree to honor them (**I agree to honor these values**, #101); About you in three short screens (about you · what you're good at and curious about · what you'd like and what you value), the last ending with **Join the community** (#103); until 25 Nov a third step, Apply: send your application. As titles: "Get to know us", "Tell us about you", "Send your application" | Values · Profile · Application (until 23 Nov), buddy matching (dropped) |
| **steward** | An admin who welcomes new people and reviews join applications (Sonia, 2026-11-22). Same family as **Community stewards**. Lowercase on screens: "A steward reads your application". Which admins are stewards is the community's, never named in core | the community team, the team, reviewer, a circle lead (as who reads a join application). A join application reads **Sent**, then **In review**. "The team" stays the word for a guest's hosts (see **the team**) |
| **{community} Portal** · **your {community} Portal account** | What people call the portal and their account on every screen and email they read ("Protopia Portal", "your Protopia Portal account"). The community's name comes from the config, never from core. Sonia, 2026-11-28 | MyCoNet (that's the software's name: code, docs and core only; the landing page's framework credit keeps it), on MyCoNet, the platform, your MyCoNet account. Someone with only a name on a task is **not on the portal yet** |
| **Joining at once** (`joinAtOnce`) | Joining the portal online is instant: Welcome, then seven short screens, **Sign up · Check your email · A photo and one line · What are you up to in this world? · A bit more about you · Who sees you · You're in**. Finishing makes the person a **joining member** straight away: no application, no steward (decision #107). Values are agreed to when booking a stay, not here (Sonia, 28 Nov) | Join application, Send application, steward review (for this way in) |
| **Sign up** | The onboarding's own name for making a **{community} Portal account**: name, email, password, nothing else. Every **Create account** link opens it | Register, Join the community (as a button here) |
| **Look around** | On Welcome: go on without an account (About) | Browse as guest |
| **Skip for now** | From the photo screen on, every screen can be skipped | Later (except the top bar's way out, **Later**) |
| **Show me to other members** | The person's own choice, made on **Who sees you** when joining (Shared or Private, then **Confirm and join**; decision #148) and later on the profile. Off until they choose. On, they are listed on Members, in search and in the counts. Not the admins' **approved**, which is about people an admin added (`show_to_members` in the database) | Make my profile public, visible, approved |
| **Who sees this** · **Anyone** · **Members** · **On site with me** · **Only me** | The eye on each section of Edit profile (`sectionVisibility`) and its four levels: **Anyone** also people who aren't signed in; **Members** everyone who has joined, here or away (the extended community and people on site); **On site with me** only people staying here while you are, and only while you both are; **Only me** nobody else, the team neither. Short on the eye button: Anyone · Members · On site · Only me. **You and {community}** says **Team** (you and the team). While **Show me to other members** is off, nothing goes beyond people on site. Your own profile: "Members see this · change" | Public, private, visibility, privacy settings, audience, Full members / Joining members and up / Everyone signed up (Growth's old five)
| **invited by** | Whose invite link someone signed up from (`/join?invite=<username>`), kept on the profile, never asked. **Invite someone** on You're in copies your own link | referrer, sponsor, how did you hear (for members) |
| **Join the community** / **You've asked to join** | The last button of About you, and the state while a steward welcomes you (decision #103). Joining means the extended community: part of it even when you're not there in person. Stewards still call it an application (Admin › Applications) | Send application, Your application is in, Submit, Under review |

## Members module

**Offers** (what I can give) and **Requests** (what I'm looking for): "+ Add offer", "+ Add request".
Not "Seeks", not "Needs". A skill you tap **share** becomes an offer (#90).

| Say | Means | Not |
|---|---|---|
| **Good at** / **Curious about** | Skills and interests, picked from one list of **groups** and **pills** (decision #89). "What are the areas you have experience with?" (was "What are you good at?" until 27 Nov, #105), "What are you curious about?" | Skills tags, Interests tags, categories |
| **What best describes you?** | Choose all that apply: Exploring, Living in a community, Looking for a community, Vision holder, Service provider, Land holder, Funder (decision #94) | Who are you in this network?, user types |
| **Personality and signs** | Myers-Briggs, Big Five, Sun, Moon and Rising, Human Design, Gene Key, Mayan sign: one profile tab (#91) | Archetypes as a tab name |
| **Your values** | A person's values as names, a word or two each (#92) | Core Values & Principles |
| **Where do you call home?** · **city** | The places a person calls home, picked from a list of cities or typed; several allowed (#97, #98) | town, location, based in |
| **About · Skills and interests · Offers and requests · Personality and signs · Growth · Travel · Links** | The profile's seven tabs, the same in Edit profile (#91) | Basic Info, Values & Purpose, Goals & Growth |
| **You and {community}** | Edit profile's tab for a community that hosts people (`hostingQuestions`, #108), after Offers and requests. Three groups: **Coming here** (What brings you to {community}? · Do you have daily work commitments? No · Yes, part-time · Yes, full-time), **Food** (Diet: No restrictions · Vegetarian · Vegan · Gluten-free · Other; Allergies, or None), **Experience and ideas** (Experience with work exchange, farms or communities; Ideas or projects you'd like to start here, each one **Suggest as a task**). A stay request asks the same questions, filled in | Intake, onboarding form, dietary requirements |
| **Keep me posted** | "News and events by email": a box on Edit profile's Links tab (and later on a stay's last screen) | Newsletter, subscribe, mailing list |
| **Explorer** · **Guest** · **On site** · **Extended community** | Where someone is, with member tiers on (#114): **Explorer** hasn't joined and has no stay; **Guest** has a stay coming and hasn't joined; **On site** a stay or room booking covers today; **Extended community** joined, or stayed before, and isn't here now. Shown instead of "Joining member" and "Member"; roles still decide voting and leading | Visitor (as a label), resident, alumni, tier names in code |
| **On site now** · **members** | The two numbers everyone may see, visitors too: people on site now (children and companions included) and members (everyone who has joined) | residents, population |
| **Stayed at {community}: Mar–May 2026** | The months of someone's stays on their profile, never the room or the price | Past bookings, stay history |

## Recognition

| Say | Means | Not |
|---|---|---|
| **badge** | Something you earn or the team gives you, shown on Achievements. Private until you **share** it; **Stop sharing** closes its public page. Admins **give** and **take back** | award, medal |
| **points** | Logged in `points_log`; shown only where the community turns on the `points` switch | |
| — | Reputation isn't stored or shown | reputation |
| **contribute** | A plain verb ("what you'll contribute", "contribute time") | Contributions (as a module, or for work-trade) |

## Places and things

**book / booking**; **booking request** when it needs approval; **item** for a bookable thing in the
manage view; **space** only for a physical space you book. **place** for anything with a pin on the Map
(a house, a garden, the spring); its kinds on screen: Accommodation, Shared spaces, Amenities, Food & gardens,
Water, Forest & trails, Gathering spots.

On screen a bookable thing's kind is **Accommodation**, **Tools** or **Spaces**. Its tags are stored as slugs and
always shown in plain words (`web/src/modules/m15-bookings/lib/tag-labels.ts`, the only place that maps them):
`dorm-1` → **Dorm 1**, `dorm-2` → **Dorm 2**, `dorm-bed` → **Dorm bed**, `main-space` → **Main space**,
`private-room` → **Private room**, `female` → **Women only**, `male` → **Men only**; any other tag is sentence-cased
(`outdoor` → **Outdoor**). Never show the slug.

**available** for a place to stay (or a tool) that nobody has booked: "Glass house 1 is available", "Available from
28 Nov", "When it's available", "Available beds", "Nothing they wanted was available"; its opposite on a calendar is
**booked** (the key: Available · Booked). Never **free** for this: next to prices it reads as no charge (Sonia,
2026-11-28: "use 'available' when talking about accommodation availability, free is confusing when also listing
prices"). **free** only means no charge.

**Change your dates** is the guest's button on a booked stay to stay longer or leave earlier (Sonia, 2026-12-08); what
they sent is **You asked to stay <dates>** until the team answers, and they can **Withdraw it**. The team's side says
**They ask for other dates** and **Answer: <dates>**. Not "extend", "modify the booking" or "date change request".

## Knowledge and the assistant

| Say | Means | Not |
|---|---|---|
| **second brain** | The community's notes repo, readable by any agent tool | knowledge base |
| **circle folder** | A circle's folder in the second brain | circle space |
| **Documents** | Files uploaded to the portal | library |
| **meeting notes**, **summary**, **transcript** | What a meeting leaves behind | |
| **the assistant** | The helper on screen; its features are **Ask** and **Do** | the agent, the MyCoNet agent, the project manager (on screen, in emails and in second-brain notes; "agent" is fine in code and docs) |

## Buttons

| Action | Say |
|---|---|
| Become part of the community | **Start joining →** (to `/join`) |
| Make an account | **Create account**, with **Sign in** beside it |
| Go back | **← {Page}** |
| Go to a page | **Open {Page} →** |
| See a whole list | **See all {things} →** |
| Add something | **+ Add {thing}** (exceptions: "+ Suggest a task", "+ New proposal") |
| Save | **Save**, **Save & continue →**, **Save as draft**. "Done" is a status, never a button |
| Take away | **Remove** = out of a list; **Delete** = gone for good; **Archive** = hidden but kept |
| Back out | **Cancel** |

## For later

Words parked until the community needs the extra layer (Sonia, 2026-11-20: "for more complexity").

| Word | Why it's parked | Until then |
|---|---|---|
| **Agreements** (the module) | No agreements yet; parked from the menu in the design review (Sonia, 2026-11-22). The word **agreement** keeps its meaning | /agreements still works by its address |

