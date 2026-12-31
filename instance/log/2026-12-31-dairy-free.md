# 2026-12-31 — Dairy free
- `20270512900000_protopia_dairy_free.sql`: `dairy_free` allowed in `user_food.diet`, read in answers, counted in the headcount, named for the WhatsApp `my_food` tool. Safe to run twice. Runs before the portal part.
- The WhatsApp team assistant's correction words (`whatsapp/team/anything.ts`, copied byte for byte on the website) are unchanged: "dairy free" sent there is still read by `gap_read_diet` on the database.
