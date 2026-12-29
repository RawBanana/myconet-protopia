---
bump: patch
title: The WhatsApp assistant keeps answering
public: The WhatsApp assistant still answers general questions after someone on the team has written, and leaves the rest to that person.
---
After a person on the team has answered someone, the assistant still answers what isn't specific to
that person. The engine (`web/src/modules/whatsapp/ai/engine.ts`, the website's copy) reads every message; the panel in
Admin says so. Only Stop turns it off for a number. No migration.
