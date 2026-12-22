-- Protopia: Roux, 22 Dec 2026: who's on the light rota is set in the system (Team setup › Stay types and the rota),
-- not in the rota's code. Run 20270210900000 and 20270210900200 again first (they add schedule_type_rules.light,
-- schedule_people.light and private.schedule_light). The core team type is on the light rota (used after everyone
-- else, at most 2 a week): Roux, Jimena, Alex. Marius is core team but rota'd like a volunteer (1100).
-- Nothing on the board moves. Safe to run again.

update public.schedule_type_rules set light = true where stay_type = 'team';
