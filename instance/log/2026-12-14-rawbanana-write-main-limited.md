# 2026-12-14 — RawBanana joins with Write, Alban moves to Member; `main` takes pushes only from named people (GitHub settings, no code)

- **Why:** Sonia, 14 Dec: RawBanana is joining the team and doesn't know the repo yet, so they contribute by pull
  request, and Sonia or Oscar accepts their work. Alban gets the same access.
- **RawBanana** (`RawBanana` on GitHub) is invited as a collaborator with **Write**. Invite pending on 14 Dec.
- **Alban** (`AlbanGeci`) went from Owner of the `protopia-community` organization to **Member**, with **Write** on
  this repo and read on `protopia-second-brain`. Owners now: `wensonia`, `brucester`, `regentribe11`.
- **`main` is now a protected branch:** only `wensonia`, `brucester`, `regentribe11` and `maxsivry` can push or merge
  to it. No review or check is required by GitHub, so `npm run ship` and direct pushes by them work as before. Force
  pushes to `main` and deleting it are blocked (GitHub's default).
- **Someone new who should push to `main`** has to be added by hand: repo Settings → Branches → `main` → Restrict who
  can push. Write alone isn't enough any more.
- **A team rule, not enforced:** GitHub lets anyone on that list merge a pull request; Sonia and Oscar are the ones
  who accept RawBanana's and Alban's.
- **Not yet tested:** that GitHub refuses a push to `main` from someone with Write who isn't on the list.
