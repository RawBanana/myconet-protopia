---
bump: patch
title: Dairy free, and several diets at once in data gaps
public: Dairy-free is now a diet you can choose, next to vegetarian, vegan and gluten-free. On the data gaps page several diets can be chosen at once.
---
`20270512900000_protopia_dairy_free.sql` allows `dairy_free` in `user_food.diet`, reads "dairy free", "lactose free" and
"sin lácteos" in answers (`private.gap_read_diet`), adds `dairy_free` to `public.schedule_headcount` and to the words the
WhatsApp tool `my_food` knows. Run it before the code. The profile, the person cards, the people board's Kitchen lens,
the schedule's eating line and the booking inbox show it. The data gaps answer for a diet is now a row of buttons, so
"gluten free and dairy free" is one answer; Everything stands alone and vegan replaces vegetarian.
