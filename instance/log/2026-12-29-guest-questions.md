# 29 Dec 2026: Guests' open questions, grouped (Claude, for Roux)

- What: see `changes/guest-questions.md`. Migration `20270426900000_protopia_guest_questions.sql` goes first: without it the section says so, and Today shows no line. No new secret (grouping uses the assistant's `MINIMAX_API_KEY`).
- Tested: unit tests, `supabase/tests/guest-questions-boundary.sql` on a local Postgres, and the pages at 390 and 1280 px in English and Spanish with made-up guests, a stand-in for the AI's answers and for the microphone.
- Not tested: the real AI's grouping, a real microphone.
- Second brain: answers go to the WhatsApp assistant's facts only, as before.
- Open: not released.
