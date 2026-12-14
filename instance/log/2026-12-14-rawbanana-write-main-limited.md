# 2026-12-14 — RawBanana joins with Write; `main` takes pushes only from named people (GitHub settings, no code)

- **Why:** Sonia, 14 Dec: RawBanana is joining the team and doesn't know the repo yet, so they contribute by pull
  request, and Sonia or Oscar accepts their work.
- **RawBanana** (`RawBanana` on GitHub) is invited as a collaborator with **Write**. Invite pending on 14 Dec.
- **`main` is now a protected branch:** only `wensonia`, `brucester`, `AlbanGeci`, `regentribe11` and `maxsivry` can
  push or merge to it, the same people as before. No review or check is required by GitHub, so `npm run ship` and
  direct pushes should work as before. Force pushes to `main` and deleting it are blocked (GitHub's default).
- **Someone new who should push to `main`** has to be added by hand: repo Settings → Branches → `main` → Restrict who
  can push. Write alone isn't enough any more.
- **A team rule, not enforced:** GitHub lets anyone on that list merge RawBanana's pull requests; Sonia and Oscar are
  the ones who do.
- **Not yet tested:** that GitHub refuses a push to `main` from RawBanana; their first days here will show it.
