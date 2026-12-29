---
bump: patch
title: WhatsApp answers in your language and in plain words
public: The assistant sticks to the language you write in, and says what it did the way a person would.
---
A dry run of about 35 questions as a guest, member, circle lead and admin showed English questions answered partly in Spanish
or German, and lines such as `shopping act: b {"qty": …}`. `plainLabel` in `whatsapp/team/hub.ts` rewords the database's lines;
the facts in them stay the database's. The website runs a copy of that file. No migration.
