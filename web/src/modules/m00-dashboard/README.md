# M00 — Today

The portal's first page (`/dashboard`): each person's own day. Design decision #160.

| File | Purpose |
|------|---------|
| `DashboardPage.tsx` | Who's asking, the events to come, then one of the two pages below |
| `TodayV4.tsx` | Everyone who has joined: turns, tasks, circles' tasks; then what's on, votes, stay, circles |
| `NewcomerV4.tsx` | Before joining: only the way in |
| `today-server.ts` | Reads one person's day, as themselves (RLS decides) |
| `today.ts` · `today.test.ts` | The order of the lists, due dates in words, turns |
| `TodayTasks.tsx` | The lists people tap: tick, status, note (`update_my_task`), Take it (`task_take`) |
| `NowAndNext.tsx` | One line of the order of events |

**Their tasks**: assigned to them or with them among its people, and bigger tasks they lead when none of its subtasks is theirs.
Never drafts, ideas or Later. **Their circles**: the ones they're in or lead, and the circle of each duty they have this week
(`schedule_duties.circle`). With neither, they see free tasks of the step the community is on, or of the next step when that one has none (`freeForStep`).
