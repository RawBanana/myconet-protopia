# 2027-01-01 — Other and allergies in the diet answer
- `20270513900000_protopia_diet_other_allergies.sql`: `gap_read_diet` understands "other:" and "allergies:" parts; trigger `data_gap_diet_extras` on `data_gaps` fills `user_food.diet_other` and `user_food.allergies`, keeps what was saved when a box is empty, and on undo brings back the earlier words (kept in `data_gaps.saved`) unless they were changed since. Safe to run twice. Runs before the portal part.
- Data gaps page: an Other button with a box for what else they don't eat, and an allergies box, under the diet buttons.
