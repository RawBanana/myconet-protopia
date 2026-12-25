---
bump: minor
title: Booking page visits counted with the website
public: false
---
The public booking page can count visits and sent requests in the website's Google Analytics (`stays.googleAnalyticsId`,
empty = off), only for visitors who said yes to counting on the website. Nothing else in the portal is counted, and no
personal details are sent (`web/src/modules/m20-stays/lib/visit-count.ts`).
