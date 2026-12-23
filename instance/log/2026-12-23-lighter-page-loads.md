# 2026-12-23 — The database was overloaded after the release; pages ask for less (Claude, for Roux)

**What happened:** from about 22:53 UTC, minutes after release #410, most hosted and localhost pages took 10 s to over a
minute or never answered. Routes that don't touch the database (`/api/version`) stayed at 0.4 s. Pages
answered in about a second again at 23:03, once people and Claude sessions had stopped opening them.

**Likeliest trigger** (from the code and the timing, not proven): every full page load got the whole menu ready, some 15
pages of 10 to 20 database reads each, one every 0.3 s without waiting for the last. Several people opened the portal at once.

**Changed:** only the page someone points at or touches is loaded ahead; other people's changes refresh an open page at most
every 15 s (was 3); the Inbox asks every 20 s (was 5), live updates still reach it at once; `stay_volunteers` counts as a read.
