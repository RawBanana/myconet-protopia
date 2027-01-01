---
bump: patch
title: Other and allergies in the data gaps diet answer
public: When the data gaps page asks what someone eats, you can now also tap Other and write what else they don't eat (for example no cilantro), and write their allergies, in the same answer.
---
`20270513900000_protopia_diet_other_allergies.sql`: `private.gap_read_diet` reads the diets before the first ";" and adds
`other` when "other:" has words; a trigger on `data_gaps` writes the words after "other:" and "allergies:" into
`user_food.diet_other` and `user_food.allergies` once a diet answer is saved (an empty box keeps what was there), and on undo brings back what was there before, unless it was changed since.
Run it before the code. The page writes "vegan; other: no cilantro; allergies: peanuts".
