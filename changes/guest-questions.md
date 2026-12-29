---
bump: minor
title: Guests' open questions, answered once
public:
  - Questions guests asked on WhatsApp that had no answer are grouped, so the same question from several people is answered once. Where the answer is already known, one tap confirms it.
  - Say an answer instead of typing it, one at a time or several at once. You check it before it is saved.
  - Today and Data gaps show how many still wait for an answer.
---
How: `web/src/modules/gaps/README.md`. Saving an answer no longer sends it to the guest unless they are ticked.
Migration: `20270426900000_protopia_guest_questions.sql`, before the code.
